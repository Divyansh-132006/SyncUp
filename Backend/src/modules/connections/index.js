import { direct } from '../../events.js'
import { rateLimit } from '../../middleware/rateLimit.js'
import { checkPair } from '../safety/index.js'
import { Router } from 'express'
import { z } from 'zod'
import { pool } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { one, peer, uuid } from '../social.js'

export const connections = Router()
const ping = z.object({ recipient_id: uuid, context_note: field(160).optional() }).strict()
const decision = z.object({ status: z.enum(['ACCEPTED','IGNORED']) }).strict()

connections.post('/ping', rateLimit(15), async (req,res) => {
  const data = ping.parse(req.body)
  const recipient = peer(data.recipient_id,req.userId)
  await checkPair([req.userId,recipient])
  const target=await one(
    `SELECT coalesce(p.ping_permission,'NETWORK') AS permission, u.role_type=s.role_type AS same_role,
      lower(u.track)=lower(s.track) AS same_track
     FROM users u CROSS JOIN users s LEFT JOIN user_settings p ON p.user_id=$1
     WHERE u.id=$1 AND s.id=$2 AND u.deactivated_at IS NULL`,[recipient,req.userId])
  if(target.permission==='NOBODY' || (target.permission==='SAME_ROLE'&&!target.same_role) ||
     (target.permission==='SAME_TRACK'&&!target.same_track)){
    throw new ApiError(403,'PING_DISABLED','This peer limits connection requests')
  }
  const { rows } = await pool.query(
    `INSERT INTO connection_pings(sender_id,recipient_id,context_note) VALUES ($1,$2,$3)
     ON CONFLICT DO NOTHING RETURNING *`, [req.userId,recipient,data.context_note ?? null])
  if (!rows.length) throw new ApiError(409,'PING_EXISTS','Connection or ping already exists')
  direct('connection.ping',rows[0])
  send(res,rows[0],201)
})

connections.get('/', async (req,res) => {
  const { rows } = await pool.query(
    `SELECT p.*, u.id AS peer_id,u.handle,u.display_name,u.avatar_url FROM connection_pings p
     JOIN users u ON u.id=CASE WHEN p.sender_id=$1 THEN p.recipient_id ELSE p.sender_id END
     WHERE u.deactivated_at IS NULL AND (p.sender_id=$1 OR p.recipient_id=$1) AND p.status<>'IGNORED'
       AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=$1 AND peer_id=u.id)
     ORDER BY p.updated_at DESC,p.id`, [req.userId])
  const data = { accepted: [], incoming: [], outgoing: [] }
  for (const row of rows) {
    const group = row.status === 'ACCEPTED' ? 'accepted' :
      row.sender_id === req.userId ? 'outgoing' : 'incoming'
    data[group].push(row)
  }
  send(res,data)
})

connections.patch('/pings/:id', async (req,res) => {
  const id = uuid.parse(req.params.id)
  const { status } = decision.parse(req.body)
  const ping = await one('SELECT sender_id,recipient_id FROM connection_pings WHERE id=$1',[id])
  if (ping.recipient_id !== req.userId) throw new ApiError(403,'RECIPIENT_ONLY','Only the recipient can respond')
  await checkPair([req.userId,ping.sender_id])
  const { rows } = await pool.query(
    `UPDATE connection_pings SET status=$1,updated_at=now()
     WHERE id=$2 AND recipient_id=$3 AND status='PENDING' RETURNING *`, [status,id,req.userId])
  if (!rows.length) throw new ApiError(409,'RESOLVED','Ping already resolved')
  send(res,rows[0])
})

connections.delete('/pings/:id',async(req,res)=>{
  const id=uuid.parse(req.params.id)
  const row=await one('SELECT status,sender_id,recipient_id FROM connection_pings WHERE id=$1',[id])
  if(row.sender_id!==req.userId && !(row.status==='ACCEPTED'&&row.recipient_id===req.userId)){
    throw new ApiError(403,'NOT_ALLOWED','Only the sender may withdraw a pending ping')
  }
  if(row.status==='IGNORED')throw new ApiError(409,'RESOLVED','Ping already resolved')
  await one('DELETE FROM connection_pings WHERE id=$1 AND status=$2 RETURNING id',[id,row.status])
  send(res,{deleted:true})
})
