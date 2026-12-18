import { digest, seal, reveal } from '../identity.js'

export async function protect(db) {
  const fingerprint = digest('config','SyncUp')
  const check = await db.query("SELECT to_regclass('identity_config') IS NOT NULL AS present")
  if (check.rows[0].present) {
    const result = await db.query('SELECT fingerprint FROM identity_config')
    if (result.rows[0]?.fingerprint !== fingerprint) throw Error('Wrong IDENTITY_KEY')
    return
  }
  await db.query(`
    LOCK TABLE users, vouch_requests, invite_codes IN ACCESS EXCLUSIVE MODE;
    ALTER TABLE invite_codes ADD COLUMN sealed_code text;
    CREATE TABLE identity_config(fingerprint text PRIMARY KEY);
    CREATE TABLE signup_codes(
      email_key text PRIMARY KEY, code_hash text, proof text,
      expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
      sent_at timestamptz NOT NULL DEFAULT now(), window_start timestamptz NOT NULL DEFAULT now(),
      sends integer NOT NULL DEFAULT 1, attempts integer NOT NULL DEFAULT 0
    );
    ALTER TABLE users ADD COLUMN email_key text UNIQUE, ADD COLUMN email_verified_at timestamptz;
    ALTER TABLE vouch_requests ADD COLUMN email_key text;
    CREATE UNIQUE INDEX pending_email_key ON vouch_requests(email_key) WHERE status='PENDING';
  `)
  await db.query('INSERT INTO identity_config VALUES ($1)',[fingerprint])
  const codes = await db.query('SELECT code,used_by FROM invite_codes')
  for (const {code,used_by} of codes.rows) {
    await db.query('UPDATE invite_codes SET code=$1,sealed_code=$2 WHERE code=$3',
      [digest('invite',code),used_by ? null : seal(code,'invites'),code])
  }
  for (const [table,column] of [['users','email'],['vouch_requests','applicant_email']]) {
    const {rows} = await db.query('SELECT id,'+column+' AS address FROM '+table)
    for (const {id,address} of rows) {
      const encrypted = seal(address,table)
      if (reveal(encrypted,table)!==address) throw Error('Email encryption failed')
      await db.query('UPDATE '+table+' SET '+column+'=$1,email_key=$2 WHERE id=$3',
        [encrypted,digest(table,address.toLowerCase()),id])
    }
    await db.query('ALTER TABLE '+table+' ALTER COLUMN email_key SET NOT NULL, ADD CHECK ('+column+" LIKE 'v1:%')")
  }
}
