import { consume } from './otp.js'
import { seal, digest, mailboxKey } from '../../identity.js'
import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { email, handle, password, profile } from '../schema.js'
import { pool, transaction } from '../../db/index.js'
import { session, accessToken, verifyToken } from '../../middleware/auth.js'
import { ApiError, send } from '../../middleware/http.js'

export const auth = Router()
const account = z.object({
  email, handle, password,
  role_type: profile.role_type,
  display_name: profile.display_name,
}).strict()
const registration = z.union([
  account.extend({invite_code:z.string().regex(/^[A-Za-z0-9_-]{32}$/)}),
  account.extend({ticket:z.string().regex(/^[0-9a-f]{64}$/)})
])

auth.post('/register', async (req, res) => {
  const input = registration.parse(req.body)
  const hash = await bcrypt.hash(input.password, 12)
  const user = await transaction(async db => {
    if (input.ticket) {
      await consume(db,input.email,input.ticket)
      const result = await db.query(
        `INSERT INTO users(email,email_key,handle,password_hash,display_name,role_type,email_verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,now()) RETURNING *`,
        [seal(input.email),mailboxKey(input.email),input.handle,hash,input.display_name,input.role_type])
      return result.rows[0]
    }
    const invite = await db.query(
      'SELECT created_by FROM invite_codes WHERE code=$1 AND used_by IS NULL AND expires_at>clock_timestamp() FOR UPDATE',
      [digest('invite',input.invite_code)])
    const invalid = new ApiError(400, 'INVALID_INVITE', 'Invalid, expired or used invite')
    if (!invite.rows.length) throw invalid
    const { rows } = await db.query(
      `INSERT INTO users(email,handle,password_hash,display_name,role_type,vouched_by,email_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [seal(input.email),input.handle,hash,input.display_name,input.role_type,invite.rows[0].created_by,mailboxKey(input.email)])
    const used = await db.query(
      'UPDATE invite_codes SET used_by=$1, sealed_code=NULL, used_at=clock_timestamp() WHERE code=$2 AND expires_at>clock_timestamp() RETURNING code',
      [rows[0].id,digest('invite',input.invite_code)])
    if (!used.rows.length) throw invalid
    return rows[0]
  })
  send(res, session(user), 201)
})

const login = z.union(['email','handle','identifier'].map(key =>
  z.object({ [key]: key === 'identifier' ? email.or(handle) : key === 'email' ? email : handle, password }).strict()
))

auth.post('/login', async (req, res) => {
  const data = login.parse(req.body)
  const identifier = data.identifier ?? data.email ?? data.handle
  const { rows } = await pool.query('SELECT * FROM users WHERE (email_key=$1 OR handle=$2) AND deactivated_at IS NULL',
    [mailboxKey(identifier),identifier])
  if (!rows.length || !await bcrypt.compare(data.password, rows[0].password_hash)) {
    throw new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid credentials')
  }
  send(res, session(rows[0]))
})

const refresh = z.object({ refresh_token: z.string().trim().min(1).max(4096) }).strict()

auth.post('/refresh', async (req,res) => {
  const { refresh_token } = refresh.parse(req.body)
  const claims = await verifyToken(refresh_token,'refresh')
  send(res,{ access_token: accessToken(claims.sub,claims.version) })
})
