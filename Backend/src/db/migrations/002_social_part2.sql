CREATE TABLE circles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  description text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE circle_members (
  circle_id uuid NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(circle_id,user_id)
);

CREATE TABLE circle_board_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('NOTE','LINK','QUESTION')),
  content varchar(280) NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  circle_id uuid REFERENCES circles(id) ON DELETE CASCADE,
  body varchar(400) NOT NULL,
  tag text,
  poll_question text,
  poll_closes_at timestamptz,
  repost_of_id uuid REFERENCES posts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((poll_question IS NULL) = (poll_closes_at IS NULL))
);

CREATE TABLE poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  label text NOT NULL,
  position integer NOT NULL CHECK(position BETWEEN 1 AND 4),
  UNIQUE(post_id,position),
  UNIQUE(post_id,id)
);

CREATE TABLE poll_votes (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  option_id uuid NOT NULL,
  voter_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,voter_id),
  FOREIGN KEY(post_id,option_id) REFERENCES poll_options(post_id,id) ON DELETE CASCADE
);

CREATE TABLE post_upvotes (
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(post_id,user_id)
);

CREATE TABLE post_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_reply_id uuid,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body varchar(400) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id,id),
  FOREIGN KEY(post_id,parent_reply_id) REFERENCES post_replies(post_id,id) ON DELETE CASCADE
);

CREATE TABLE connection_pings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  context_note varchar(160),
  status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','ACCEPTED','IGNORED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(sender_id,recipient_id),
  CHECK(sender_id <> recipient_id)
);

CREATE UNIQUE INDEX active_pair ON connection_pings
  (least(sender_id,recipient_id), greatest(sender_id,recipient_id)) WHERE status <> 'IGNORED';

CREATE TABLE direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body varchar(1000) NOT NULL,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK(sender_id <> recipient_id)
);

CREATE INDEX ON circles (created_by);
CREATE INDEX ON circles (created_at);
CREATE INDEX ON circle_members (user_id);
CREATE INDEX ON circle_board_items (circle_id);
CREATE INDEX ON circle_board_items (author_id);
CREATE INDEX ON circle_board_items (created_at);
CREATE INDEX ON circle_board_items (expires_at);
CREATE INDEX ON posts (author_id);
CREATE INDEX ON posts (circle_id);
CREATE INDEX ON posts (repost_of_id);
CREATE INDEX ON posts (created_at);
CREATE INDEX ON poll_votes (option_id);
CREATE INDEX ON poll_votes (voter_id);
CREATE INDEX ON poll_votes (created_at);
CREATE INDEX ON post_upvotes (user_id);
CREATE INDEX ON post_upvotes (created_at);
CREATE INDEX ON post_replies (parent_reply_id);
CREATE INDEX ON post_replies (author_id);
CREATE INDEX ON post_replies (created_at);
CREATE INDEX ON connection_pings (recipient_id);
CREATE INDEX ON connection_pings (created_at);
CREATE INDEX ON direct_messages (recipient_id);
CREATE INDEX ON direct_messages (created_at);
CREATE INDEX ON direct_messages (sender_id,recipient_id,created_at);
