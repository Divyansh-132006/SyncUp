CREATE TABLE uploaded_images (
  url text PRIMARY KEY DEFAULT ('/api/uploads/image/' || gen_random_uuid()::text),
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON uploaded_images(owner_id, created_at);
ALTER TABLE users ADD COLUMN avatar_url text REFERENCES uploaded_images(url) ON DELETE SET NULL;
ALTER TABLE posts ADD COLUMN image_url text REFERENCES uploaded_images(url) ON DELETE SET NULL;
CREATE INDEX ON users(avatar_url) WHERE avatar_url IS NOT NULL;
CREATE INDEX ON posts(image_url) WHERE image_url IS NOT NULL;