import { statusChanged } from '../../events.js'
import { Router } from 'express'
import { z } from 'zod'
import { pool } from '../../db/index.js'
import { send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { one } from '../social.js'

export const status = Router()
const mode = z.enum(['STUDY','WORK','BREAK','OPEN'])
const checkIn = z.object({
  mode,
  label: field(100),
  location_hint: field(80).nullish(),
  duration_minutes: z.number().int().min(15).max(240).default(60)
}).strict()

status.put('/me', async (req,res) => {
  const data = checkIn.parse(req.body)
  const row = await one(
    `INSERT INTO live_statuses(user_id,mode,label,location_hint,expires_at)
     VALUES ($1,$2,$3,$4,now()+$5::int*interval '1 minute')
     ON CONFLICT(user_id) DO UPDATE SET mode=excluded.mode,label=excluded.label,
       location_hint=excluded.location_hint,expires_at=excluded.expires_at,updated_at=now()
     RETURNING *`, [req.userId,data.mode,data.label,data.location_hint ?? null,data.duration_minutes])
  await statusChanged(req,row.expires_at)
  send(res,row)
})

status.get('/', async (req,res) => {
  const filter = z.object({ mode: mode.optional() }).strict().parse(req.query)
  const { rows } = await pool.query(
    `SELECT s.*,u.handle,u.display_name FROM live_statuses s JOIN users u ON u.id=s.user_id
     WHERE s.expires_at>now() AND ($2::text IS NULL OR s.mode=$2)
     AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=$1 AND peer_id=s.user_id)
     ORDER BY s.updated_at DESC,s.user_id`, [req.userId,filter.mode ?? null])
  send(res,rows)
})

status.delete('/me', async (req,res) => {
  await pool.query('DELETE FROM live_statuses WHERE user_id=$1',[req.userId])
  await statusChanged(req,null)
  send(res,{ cleared: true })
})
