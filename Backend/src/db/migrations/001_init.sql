CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE NOT NULL CHECK (email = lower(email)),
  password_hash text NOT NULL,
  handle text UNIQUE NOT NULL CHECK (handle = lower(handle)),
  display_name text NOT NULL,
  role_type text NOT NULL CHECK (role_type IN ('STUDENT','EMPLOYEE')),
  role_badge text,
  track text,
  bio varchar(160),
  vouch_quota integer NOT NULL DEFAULT 3 CHECK (vouch_quota >= 0),
  vouched_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE invite_codes (
  code text PRIMARY KEY,
  created_by uuid NOT NULL REFERENCES users(id),
  used_by uuid UNIQUE REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((used_by IS NULL) = (used_at IS NULL))
);

CREATE TABLE vouch_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  applicant_name text NOT NULL,
  applicant_email text NOT NULL,
  profile_link text NOT NULL,
  role_type text NOT NULL CHECK (role_type IN ('STUDENT','EMPLOYEE')),
  track text NOT NULL,
  note text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pending_email ON vouch_requests(applicant_email) WHERE status='PENDING';
