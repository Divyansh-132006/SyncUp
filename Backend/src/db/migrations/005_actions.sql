ALTER TABLE users ADD COLUMN deactivated_at timestamptz;
ALTER TABLE direct_messages ADD COLUMN hidden_by_sender boolean NOT NULL DEFAULT false;

CREATE TABLE user_settings (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme_mode text NOT NULL DEFAULT 'SYSTEM' CHECK (theme_mode IN ('LIGHT','DARK','SYSTEM')),
  compact_mode boolean NOT NULL DEFAULT false,
  low_data_mode boolean NOT NULL DEFAULT false,
  compress_images boolean NOT NULL DEFAULT true,
  notify_pings boolean NOT NULL DEFAULT true,
  notify_dms boolean NOT NULL DEFAULT true,
  notify_breaks boolean NOT NULL DEFAULT false,
  profile_visibility text NOT NULL DEFAULT 'NETWORK' CHECK (profile_visibility IN ('NETWORK','CONNECTIONS')),
  ping_permission text NOT NULL DEFAULT 'NETWORK' CHECK (ping_permission IN ('NETWORK','SAME_ROLE','SAME_TRACK','NOBODY'))
);
CREATE INDEX ON invite_codes(created_by,expires_at) WHERE used_by IS NULL;