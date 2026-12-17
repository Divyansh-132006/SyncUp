CREATE TABLE break_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  topic varchar(120) NOT NULL,
  max_participants integer NOT NULL DEFAULT 12 CHECK (max_participants BETWEEN 1 AND 20),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE break_room_participants (
  room_id uuid NOT NULL REFERENCES break_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('SPEAKER','LISTENER')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz,
  PRIMARY KEY(room_id,user_id)
);

CREATE TABLE live_statuses (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('STUDY','WORK','BREAK','OPEN')),
  label varchar(100) NOT NULL,
  location_hint varchar(80),
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_blocks (
  blocker_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(blocker_id,blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE VIEW blocked_pairs AS
  SELECT blocker_id AS viewer_id, blocked_id AS peer_id FROM user_blocks
  UNION ALL
  SELECT blocked_id, blocker_id FROM user_blocks;

CREATE TABLE user_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason varchar(240) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (reporter_id <> target_user_id)
);

CREATE INDEX ON break_rooms(host_id);
CREATE INDEX ON break_rooms(expires_at);
CREATE INDEX ON break_rooms(created_at DESC,id);
CREATE INDEX ON break_room_participants(user_id);
CREATE INDEX ON live_statuses(expires_at);
CREATE INDEX ON live_statuses(mode,updated_at DESC,user_id);
CREATE INDEX ON user_blocks(blocked_id,blocker_id);
CREATE INDEX ON user_blocks(created_at);
CREATE INDEX ON user_reports(reporter_id);
CREATE INDEX ON user_reports(target_user_id,created_at DESC);
CREATE INDEX ON user_reports(created_at);
CREATE INDEX ON direct_messages(recipient_id,sender_id,created_at);
CREATE INDEX ON posts(created_at DESC,id);
CREATE INDEX ON posts(circle_id,created_at DESC,id);
CREATE INDEX ON post_replies(post_id,created_at,id);
CREATE INDEX ON circle_board_items(circle_id,expires_at);
CREATE INDEX ON users(vouched_by);
CREATE INDEX ON users(created_at);
CREATE INDEX ON invite_codes(created_by);
CREATE INDEX ON invite_codes(expires_at);
CREATE INDEX ON invite_codes(created_at);
CREATE INDEX ON vouch_requests(reviewed_by);
CREATE INDEX ON vouch_requests(created_at,id);
