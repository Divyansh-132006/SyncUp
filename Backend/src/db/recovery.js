import { mailboxKey, reveal } from '../identity.js'

export async function recovery(db) {
  const {rows} = await db.query("SELECT to_regclass('password_resets') IS NOT NULL AS present")
  if (rows[0].present) return
  await db.query(`
    ALTER TABLE users ADD COLUMN session_version integer NOT NULL DEFAULT 0;
    CREATE TABLE password_resets (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      code_hash text,
      sent_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
      attempts integer NOT NULL DEFAULT 0,
      window_start timestamptz NOT NULL DEFAULT now(),
      sends integer NOT NULL DEFAULT 1
    );
  `)
  // Existing unique email_key prevents concurrent registrations and alias collisions.
  // Abort the whole migration on collision. Never merge accounts automatically.
  const users = await db.query('SELECT id,email,email_key FROM users')
  for (const user of users.rows) {
    const key = mailboxKey(reveal(user.email))
    if (user.email_key !== key) await db.query('UPDATE users SET email_key=$1 WHERE id=$2',[key,user.id])
  }
}
