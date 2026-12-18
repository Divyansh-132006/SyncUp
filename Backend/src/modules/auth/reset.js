import { randomInt } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { z } from 'zod'
import { pool, transaction } from '../../db/index.js'
import { digest, mailboxKey, reveal } from '../../identity.js'
import { disconnect } from '../../events.js'
import { ApiError, send } from '../../middleware/http.js'
import { email, password } from '../schema.js'
import { mailer } from './otp.js'

export const reset = Router()
const address = z.object({email}).strict()
const change = address.extend({code:z.string().regex(/^\d{6}$/), password})

reset.post('/request', async (req,res) => {
  const {email} = address.parse(req.body)
  const key = mailboxKey(email)
  const code = randomInt(1000000).toString().padStart(6,'0')
  const hash = digest('reset',key+code)
  const {rows} = await pool.query(`
    WITH issued AS (
      INSERT INTO password_resets AS r(user_id,code_hash)
      SELECT id,$2 FROM users WHERE email_key=$1 AND deactivated_at IS NULL
      ON CONFLICT(user_id) DO UPDATE SET code_hash=$2,attempts=0,sent_at=now(),
        expires_at=now()+interval '5 minutes',
        sends=CASE WHEN r.window_start<=now()-interval '1 hour' THEN 1 ELSE r.sends+1 END,
        window_start=CASE WHEN r.window_start<=now()-interval '1 hour' THEN now() ELSE r.window_start END
      WHERE r.sent_at<=now()-interval '60 seconds'
        AND (r.sends<5 OR r.window_start<=now()-interval '1 hour')
      RETURNING user_id
    ) SELECT u.email FROM issued i JOIN users u ON u.id=i.user_id`,[key,hash])
  // Keep the same response and avoid waiting on SMTP for existing accounts.
  send(res,{accepted:true},202)
  if (rows.length) {
    try { await mailer.send(reveal(rows[0].email),code,'password reset') }
    catch {
      await pool.query('UPDATE password_resets SET code_hash=NULL WHERE code_hash=$1',[hash])
        .catch(()=>{})
      console.error('Password reset delivery failed')
    }
  }
})

reset.post('/confirm', async (req,res) => {
  const input = change.parse(req.body)
  const key = mailboxKey(input.email)
  const hash = digest('reset',key+input.code)
  const id = await transaction(async db => {
    // A failed guess must commit its attempt counter. Only one request can consume a code.
    const {rows} = await db.query(`UPDATE password_resets r SET attempts=attempts+1,
        code_hash=CASE WHEN code_hash=$2 THEN NULL ELSE code_hash END
      FROM users u WHERE u.id=r.user_id AND u.email_key=$1 AND u.deactivated_at IS NULL
        AND r.code_hash IS NOT NULL AND r.expires_at>clock_timestamp() AND r.attempts<5
      RETURNING u.id, r.attempts, r.code_hash`,[key,hash])
    if (!rows.length || rows[0].code_hash !== null) return null
    const passwordHash = await bcrypt.hash(input.password,12)
    const result = await db.query(`UPDATE users SET password_hash=$1, session_version=session_version+1
      WHERE id=$2 AND deactivated_at IS NULL RETURNING id`,[passwordHash,rows[0].id])
    if (!result.rows.length) return null
    await db.query('DELETE FROM push_devices WHERE user_id=$1',[rows[0].id])
    return rows[0].id
  })
  if (!id) throw new ApiError(400,'INVALID_RESET','Invalid or expired code. Request another code if needed.')
  disconnect(id)
  send(res,{changed:true})
})
