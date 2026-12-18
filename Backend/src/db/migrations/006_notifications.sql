ALTER TABLE user_settings ADD COLUMN notify_posts boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_circles boolean NOT NULL DEFAULT true,
  ADD COLUMN notify_invites boolean NOT NULL DEFAULT true;

CREATE TABLE push_devices (
  token_key text PRIMARY KEY,
  encrypted_token text NOT NULL,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_sent timestamptz
);
CREATE INDEX ON push_devices(user_id);

-- Only server-side triggers create inbox entries. No copies of message or post text.
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  actor uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL,
  target uuid NOT NULL,
  source uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz,
  dispatched boolean NOT NULL DEFAULT false,
  CHECK (recipient<>actor),
  UNIQUE(recipient,actor,kind,source)
);
CREATE INDEX ON notifications(recipient,created_at DESC);
CREATE INDEX ON notifications(created_at) WHERE NOT dispatched;
CREATE INDEX ON notifications(source);

CREATE FUNCTION inbox_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  who uuid;
  dest uuid;
  item uuid;
  origin uuid;
  action text;
BEGIN
  IF TG_TABLE_NAME='post_upvotes' THEN
    IF TG_OP='DELETE' THEN
      DELETE FROM notifications WHERE kind='like' AND source=OLD.post_id AND actor=OLD.user_id;
      RETURN OLD;
    END IF;
    who:=NEW.user_id; item:=NEW.post_id; origin:=item; action:='like';
    SELECT author_id INTO dest FROM posts WHERE id=item;
  ELSIF TG_TABLE_NAME='post_replies' THEN
    who:=NEW.author_id; item:=NEW.post_id; origin:=NEW.id;
    IF NEW.parent_reply_id IS NULL THEN
      action:='comment'; SELECT author_id INTO dest FROM posts WHERE id=item;
    ELSE
      action:='reply'; SELECT author_id INTO dest FROM post_replies WHERE id=NEW.parent_reply_id;
    END IF;
  ELSIF TG_TABLE_NAME='posts' THEN
    who:=NEW.author_id; item:=NEW.id; origin:=NEW.id;
    IF NEW.repost_of_id IS NOT NULL THEN
      action:='repost'; SELECT author_id INTO dest FROM posts WHERE id=NEW.repost_of_id;
    END IF;
    IF NEW.circle_id IS NOT NULL THEN
      INSERT INTO notifications(recipient,actor,kind,target,source)
      SELECT m.user_id,who,'circle',item,origin FROM circle_members m
      WHERE m.circle_id=NEW.circle_id AND m.user_id<>who AND m.user_id IS DISTINCT FROM dest
        AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=m.user_id AND peer_id=who);
    END IF;
  ELSIF TG_TABLE_NAME='connection_pings' THEN
    origin:=NEW.id;
    IF NEW.status='PENDING' THEN
      action:='ping'; who:=NEW.sender_id; dest:=NEW.recipient_id;
    ELSIF NEW.status='ACCEPTED' THEN
      action:='accepted'; who:=NEW.recipient_id; dest:=NEW.sender_id;
    END IF;
    item:=who;
  ELSIF TG_TABLE_NAME='direct_messages' THEN
    who:=NEW.sender_id; dest:=NEW.recipient_id; origin:=NEW.id; item:=who; action:='dm';
  ELSIF TG_TABLE_NAME='break_room_participants' THEN
    IF NEW.left_at IS NOT NULL THEN RETURN NEW; END IF;
    who:=NEW.user_id; origin:=NEW.room_id; item:=origin; action:='break';
    SELECT host_id INTO dest FROM break_rooms WHERE id=item;
  ELSIF TG_TABLE_NAME='users' THEN
    dest:=NEW.vouched_by; who:=NEW.id; item:=who; origin:=who; action:='invite';
  END IF;
  IF dest IS NOT NULL AND who<>dest AND NOT EXISTS
    (SELECT FROM blocked_pairs WHERE viewer_id=dest AND peer_id=who) THEN
    INSERT INTO notifications(recipient,actor,kind,target,source)
    VALUES(dest,who,action,item,origin) ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER inbox_vote AFTER INSERT OR DELETE ON post_upvotes FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_reply AFTER INSERT ON post_replies FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_post AFTER INSERT ON posts FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_ping AFTER INSERT OR UPDATE OF status ON connection_pings FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_message AFTER INSERT ON direct_messages FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_break AFTER INSERT OR UPDATE OF joined_at ON break_room_participants FOR EACH ROW EXECUTE FUNCTION inbox_event();
CREATE TRIGGER inbox_invite AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION inbox_event();

CREATE FUNCTION clear_blocked_inbox() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM notifications WHERE (recipient=NEW.blocker_id AND actor=NEW.blocked_id)
    OR (recipient=NEW.blocked_id AND actor=NEW.blocker_id);
  RETURN NEW;
END $$;
CREATE TRIGGER inbox_block AFTER INSERT ON user_blocks FOR EACH ROW EXECUTE FUNCTION clear_blocked_inbox();

CREATE VIEW visible_inbox AS
SELECT n.*,u.display_name,u.avatar_url,
  CASE WHEN n.kind IN ('like','dm') THEN n.target ELSE n.id END AS group_id
FROM notifications n
JOIN users u ON u.id=n.actor AND u.deactivated_at IS NULL
JOIN users viewer ON viewer.id=n.recipient AND viewer.deactivated_at IS NULL
LEFT JOIN user_settings s ON s.user_id=n.recipient
WHERE n.created_at>now()-interval '30 days'
AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=n.recipient AND peer_id=n.actor)
AND CASE
  WHEN n.kind IN ('like','comment','reply','circle','repost') THEN
    (CASE WHEN n.kind='circle' THEN coalesce(s.notify_circles,true) ELSE coalesce(s.notify_posts,true) END)
    AND EXISTS (SELECT FROM posts p JOIN users a ON a.id=p.author_id AND a.deactivated_at IS NULL
      WHERE p.id=n.target AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=n.recipient AND peer_id=p.author_id)
      AND (p.circle_id IS NULL OR EXISTS (SELECT FROM circle_members WHERE circle_id=p.circle_id AND user_id=n.recipient))
      AND (n.kind<>'repost' OR p.repost_of_id IS NOT NULL))
    AND (n.kind NOT IN ('comment','reply') OR EXISTS (SELECT FROM post_replies WHERE id=n.source))
  WHEN n.kind IN ('ping','accepted') THEN coalesce(s.notify_pings,true)
    AND EXISTS (SELECT FROM connection_pings WHERE id=n.source AND status=CASE WHEN n.kind='ping' THEN 'PENDING' ELSE 'ACCEPTED' END)
  WHEN n.kind='dm' THEN coalesce(s.notify_dms,true) AND EXISTS
    (SELECT FROM connection_pings WHERE status IN ('PENDING','ACCEPTED') AND
     ((sender_id=n.actor AND recipient_id=n.recipient) OR (sender_id=n.recipient AND recipient_id=n.actor)))
    AND EXISTS (SELECT FROM direct_messages WHERE id=n.source)
  WHEN n.kind='break' THEN coalesce(s.notify_breaks,false) AND EXISTS
    (SELECT FROM break_rooms r JOIN break_room_participants b ON b.room_id=r.id
      WHERE r.id=n.target AND r.closed_at IS NULL AND r.expires_at>now() AND b.user_id=n.recipient AND b.left_at IS NULL)
  WHEN n.kind='invite' THEN coalesce(s.notify_invites,true) AND
    (NOT EXISTS (SELECT FROM user_settings WHERE user_id=n.actor AND profile_visibility='CONNECTIONS')
      OR EXISTS (SELECT FROM connection_pings WHERE status='ACCEPTED' AND
        ((sender_id=n.actor AND recipient_id=n.recipient) OR (sender_id=n.recipient AND recipient_id=n.actor))))
  ELSE false END;
