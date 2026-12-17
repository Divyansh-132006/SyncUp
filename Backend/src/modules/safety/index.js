import { Router } from 'express'
import { z } from 'zod'
import { pool } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { one, peer } from '../social.js'

export const safety = Router()
const report = z.object({ reason: field(240) }).strict()

export async function checkPair(ids,db = pool) {
  const { rows } = await db.query('SELECT 1 FROM blocked_pairs WHERE viewer_id=$1 AND peer_id=$2',ids)
  if (rows.length) throw new ApiError(403,'BLOCKED','Interaction unavailable')
}

safety.param('userId', async (req,res,next,value) => {
  req.targetId = peer(value,req.userId)
  await one('SELECT id FROM users WHERE id=$1',[req.targetId])
  next()
})

safety.post('/block/:userId', async (req,res) => {
  await pool.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
    [req.userId,req.targetId])
  send(res,{ blocked: true })
})

safety.delete('/block/:userId', async (req,res) => {
  await pool.query('DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2',[req.userId,req.targetId])
  send(res,{ blocked: false })
})

safety.post('/report/:userId', async (req,res) => {
  const { reason } = report.parse(req.body)
  const row = await one(
    'INSERT INTO user_reports(reporter_id,target_user_id,reason) VALUES ($1,$2,$3) RETURNING id,created_at',
    [req.userId,req.targetId,reason])
  send(res,row,201)
})

safety.get('/blocks',async(req,res)=>{
  const {rows}=await pool.query(
    'SELECT u.id,u.display_name,u.handle FROM user_blocks b JOIN users u ON u.id=b.blocked_id WHERE b.blocker_id=$1 ORDER BY b.created_at DESC',[req.userId])
  send(res,rows)
})
