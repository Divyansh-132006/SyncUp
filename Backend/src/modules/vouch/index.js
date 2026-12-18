import { seal, digest } from '../../identity.js'
import { Router } from 'express'
import { createInvite } from '../invite.js'
import { z } from 'zod'
import { email, field, role } from '../schema.js'
import { pool, transaction } from '../../db/index.js'
import { authenticate } from '../../middleware/auth.js'
import { ApiError, send } from '../../middleware/http.js'

export const vouch = Router()
const application = z.object({
  applicant_name: field(80),
  applicant_email: email,
  profile_link: field(2048).url().regex(/^https?:\/\//i),
  role_type: role,
  track: field(80),
  note: field(500).optional()
}).strict()

vouch.post('/request', async (req, res) => {
  const a = application.parse(req.body)
  const { rows } = await pool.query(
    `INSERT INTO vouch_requests(applicant_name,applicant_email,profile_link,role_type,track,note,email_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,status,created_at`,
    [a.applicant_name,seal(a.applicant_email,'vouch_requests'),a.profile_link,a.role_type,a.track,a.note ?? null,digest('vouch_requests',a.applicant_email)])
  send(res, rows[0], 201)
})

vouch.get('/requests', authenticate, async (req, res) => {
  const { rows } = await pool.query("SELECT id,applicant_name,profile_link,role_type,track,note,status,created_at FROM vouch_requests WHERE status='PENDING' ORDER BY created_at,id")
  send(res, rows)
})

vouch.post('/requests/:id/approve', authenticate, async (req, res) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params)
  z.object({}).strict().optional().parse(req.body)
  const result = await transaction(async db => {
    const { rows } = await db.query('SELECT status FROM vouch_requests WHERE id=$1 FOR UPDATE', [id])
    if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Request not found')
    if (rows[0].status !== 'PENDING') throw new ApiError(409, 'REVIEWED', 'Already reviewed')
    const quota = await db.query(
      'UPDATE users SET vouch_quota=vouch_quota-1 WHERE id=$1 AND deactivated_at IS NULL AND vouch_quota>0 RETURNING vouch_quota',
      [req.userId])
    if (!quota.rows.length) throw new ApiError(403, 'NO_QUOTA', 'No vouches left')
    await db.query("UPDATE vouch_requests SET status='APPROVED',reviewed_by=$1 WHERE id=$2", [req.userId,id])
    const invite = await createInvite(db,req.userId)
    return { id, status: 'APPROVED', ...invite, ...quota.rows[0] }
  })
  send(res, result)
})
