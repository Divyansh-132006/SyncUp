import { randomBytes, randomInt } from 'node:crypto'
import { Router } from 'express'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { digest, mailboxKey } from '../../identity.js'
import { pool } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { email } from '../schema.js'

export const otp = Router()
const address = z.object({email}).strict()
const failure = () => new ApiError(400,'INVALID_CODE','Code invalid or expired. Request a new code if needed.')

function approved(email) {
  const domains = (process.env.APPROVED_EMAIL_DOMAINS || '').toLowerCase().split(',').map(x => x.trim()).filter(Boolean)
  if (!domains.length) throw new ApiError(503,'UNAVAILABLE','Email signup is not configured yet. Use an invite or request a vouch.')
  if (!domains.includes(email.split('@')[1])) throw new ApiError(400,'DOMAIN','Use an approved college or company email, or join by invite.')
}

export function gmailTransport() {
  const {SMTP_USER,SMTP_PASS,SMTP_HOST,SMTP_PORT,SMTP_SECURE} = process.env
  if (SMTP_HOST !== 'smtp.gmail.com' || SMTP_PORT !== '465' || SMTP_SECURE !== 'true')
    throw Error('Expected Gmail SMTP with TLS on port 465')
  return nodemailer.createTransport({
    host:SMTP_HOST, port:465, secure:true, connectionTimeout:6000, greetingTimeout:5000, socketTimeout:10000,
    auth:{user:SMTP_USER,pass:SMTP_PASS.replace(/\s/g,'')}
  })
}

export const mailer = {
  async send(email,code,purpose='verification') {
    const subject = 'Your SyncUp '+purpose+' code'
    const text = 'Your SyncUp '+purpose+' code is '+code+'. It expires in 5 minutes. Never share it. Ignore this email if you did not request it.'
    if (process.env.SMTP_USER && process.env.SMTP_PASS) {
      await gmailTransport().sendMail({
        from:{name:'SyncUp',address:process.env.SMTP_USER},to:email,
        subject,text
      })
      return
    }
    const response = await fetch('https://api.resend.com/emails',{
      method:'POST', redirect:'error', signal:AbortSignal.timeout(9000),
      headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},
      body:JSON.stringify({from:process.env.RESEND_FROM,to:[email],subject,text})
    })
    if (!response.ok) throw Error('Delivery failed')
  }
}

otp.post('/send', async (req,res) => {
  const {email} = address.parse(req.body)
  approved(email)
  if (!(process.env.SMTP_USER && process.env.SMTP_PASS) && !(process.env.RESEND_API_KEY && process.env.RESEND_FROM))
    throw new ApiError(503,'UNAVAILABLE','Email delivery is unavailable. Use an invite or request a vouch.')
  const key = mailboxKey(email)
  const code = randomInt(1000000).toString().padStart(6,'0')
  const hash = digest('otp',digest('users',email)+code)
  await pool.query("DELETE FROM signup_codes WHERE sent_at < now()-interval '1 day'")
  const result = await pool.query(`INSERT INTO signup_codes AS c(email_key,code_hash)
    VALUES ($1,$2) ON CONFLICT(email_key) DO UPDATE SET code_hash=$2, proof=NULL,
    attempts=0, sent_at=now(),expires_at=now()+interval '5 minutes',
    sends=CASE WHEN c.window_start<=now()-interval '1 hour' THEN 1 ELSE c.sends+1 END,
    window_start=CASE WHEN c.window_start<=now()-interval '1 hour' THEN now() ELSE c.window_start END
    WHERE c.sent_at<=now()-interval '60 seconds' AND (c.sends<5 OR c.window_start<=now()-interval '1 hour')
    RETURNING email_key`,[key,hash])
  if (!result.rows.length) throw new ApiError(429,'COOLDOWN','Wait one minute between codes. Limit 5 per hour.')
  try { await mailer.send(email,code) }
  catch {
    await pool.query('UPDATE signup_codes SET code_hash=NULL WHERE email_key=$1 AND code_hash=$2',[key,hash])
    throw new ApiError(503,'DELIVERY','Could not send the code. Try again in a minute.')
  }
  send(res,{sent:true})
})

otp.post('/verify', async (req,res) => {
  const {email,code} = address.extend({code:z.string().regex(/^\d{6}$/)}).parse(req.body)
  approved(email)
  const key = mailboxKey(email)
  const ticket = randomBytes(32).toString('hex')
  const {rows} = await pool.query(`UPDATE signup_codes SET attempts=attempts+1,
    proof=CASE WHEN code_hash=$2 THEN $3 END,
    expires_at=CASE WHEN code_hash=$2 THEN now()+interval '15 minutes' ELSE expires_at END,
    code_hash=CASE WHEN code_hash=$2 OR attempts>=4 THEN NULL ELSE code_hash END
    WHERE email_key=$1 AND expires_at>clock_timestamp() AND code_hash IS NOT NULL AND attempts<5
    RETURNING proof IS NOT NULL AS valid`,[key,digest('otp',digest('users',email)+code),digest('ticket',email+ticket)])
  if (!rows[0]?.valid) throw failure()
  const existing = await pool.query('SELECT 1 FROM users WHERE email_key=$1',[mailboxKey(email)])
  if (existing.rows.length) throw new ApiError(409,'REGISTERED','This email is already registered. Sign in or reset your password.')
  send(res,{ticket})
})

export async function consume(db,email,ticket) {
  approved(email)
  const {rows} = await db.query(`UPDATE signup_codes SET proof=NULL
    WHERE email_key=$1 AND proof=$2 AND expires_at>clock_timestamp() RETURNING email_key`,
    [mailboxKey(email),digest('ticket',email+ticket)])
  if (!rows.length) throw new ApiError(400,'EXPIRED','Verify your email again to continue.')
}
