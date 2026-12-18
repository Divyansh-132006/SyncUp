import { randomBytes } from 'node:crypto'
import { digest, seal } from '../identity.js'

export async function createInvite(db,id) {
  const code = randomBytes(24).toString('base64url')
  const {rows} = await db.query(
    `INSERT INTO invite_codes(code,created_by,expires_at,sealed_code)
     VALUES ($1,$2,now()+interval '48 hours',$3) RETURNING expires_at`,
    [digest('invite',code),id,seal(code,'invites')])
  return {invite_code:code,expires_at:rows[0].expires_at}
}
