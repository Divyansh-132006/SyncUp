import { Router } from 'express'
import { createInvite } from '../invite.js'
import { reveal } from '../../identity.js'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { pool, transaction } from '../../db/index.js'
import { authenticate } from '../../middleware/auth.js'
import { ApiError, send } from '../../middleware/http.js'
import { closeRoom, disconnect, statusChanged } from '../../events.js'
import { one, uuid } from '../social.js'

export const settings = Router()
settings.use(authenticate)
const fields = {
  theme_mode: z.enum(['LIGHT','DARK','SYSTEM']),
  compact_mode: z.boolean(),
  low_data_mode: z.boolean(),
  compress_images: z.boolean(),
  notify_posts: z.boolean(),
  notify_circles: z.boolean(),
  notify_invites: z.boolean(),
  notify_pings: z.boolean(),
  notify_dms: z.boolean(),
  notify_breaks: z.boolean(),
  profile_visibility: z.enum(['NETWORK','CONNECTIONS']),
  ping_permission: z.enum(['NETWORK','SAME_ROLE','SAME_TRACK','NOBODY'])
}
const patch = z.object(fields).partial().strict().refine(p=>Object.keys(p).length>0)

settings.get('/me/preferences', async (req,res)=>{
  await pool.query('INSERT INTO user_settings(user_id) VALUES ($1) ON CONFLICT DO NOTHING',[req.userId])
  send(res,await one('SELECT * FROM user_settings WHERE user_id=$1',[req.userId]))
})

settings.patch('/me/preferences', async (req,res)=>{
  const data = patch.parse(req.body)
  // Identifiers come from the schema only. Bind every user-supplied value.
  const keys = Object.keys(fields).filter(k=>Object.hasOwn(data,k))
  const values = keys.map((_,i)=>'$'+(i+2))
  const updates = keys.map(k=>k+'=excluded.'+k)
  send(res,await one(
    `INSERT INTO user_settings(user_id,${keys.join(',')}) VALUES ($1,${values.join(',')})
     ON CONFLICT(user_id) DO UPDATE SET ${updates.join(',')} RETURNING *`,
    [req.userId,...keys.map(k=>data[k])]))
})

settings.get('/me/invites',async(req,res)=>{
  const result = await one(
    `SELECT vouch_quota, COALESCE((SELECT json_agg(json_build_object(
       'invite_code',sealed_code,'expires_at',expires_at) ORDER BY expires_at)
       FROM invite_codes WHERE created_by=$1 AND used_by IS NULL AND expires_at>now()),'[]') AS invites
     FROM users WHERE id=$1`,[req.userId])
  for (const invite of result.invites) invite.invite_code = reveal(invite.invite_code,'invites')
  send(res,result)
})

settings.post('/me/invites',async(req,res)=>{
  const result = await transaction(async db=>{
    const quota = await db.query(
      'UPDATE users SET vouch_quota=vouch_quota-1 WHERE id=$1 AND deactivated_at IS NULL AND vouch_quota>0 RETURNING vouch_quota',[req.userId])
    if (!quota.rows.length) throw new ApiError(403,'NO_QUOTA','No vouches left')
    const code = await createInvite(db,req.userId)
    return {...code,...quota.rows[0]}
  })
  send(res,result,201)
})

settings.get('/:id',async(req,res)=>{
  const id = uuid.parse(req.params.id)
  send(res,await one(
    `SELECT u.id,u.handle,u.display_name,u.role_type,u.role_badge,u.track,u.bio,u.avatar_url
     FROM users u LEFT JOIN user_settings s ON s.user_id=u.id
     WHERE u.id=$1 AND u.deactivated_at IS NULL
     AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=$2 AND peer_id=u.id)
     AND (u.id=$2 OR coalesce(s.profile_visibility,'NETWORK')='NETWORK'
       OR EXISTS (SELECT FROM connection_pings WHERE status='ACCEPTED' AND
         ((sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1))))`,[id,req.userId]))
})

settings.delete('/me',async(req,res)=>{
  const input = z.object({confirm:z.literal('DEACTIVATE'),password:z.string().min(1).max(72)}).strict().parse(req.body)
  const id = req.userId
  const user = await one('SELECT password_hash FROM users WHERE id=$1',[id])
  if (!await bcrypt.compare(input.password,user.password_hash)) throw new ApiError(403,'INVALID_PASSWORD','Incorrect password')
  const rooms = await transaction(async db=>{
    await db.query('UPDATE users SET deactivated_at=now() WHERE id=$1',[id])
    await db.query('DELETE FROM invite_codes WHERE created_by=$1 AND used_by IS NULL',[id])
    await db.query('DELETE FROM push_devices WHERE user_id=$1',[id])
    await db.query('DELETE FROM live_statuses WHERE user_id=$1',[id])
    await db.query("DELETE FROM connection_pings WHERE (sender_id=$1 OR recipient_id=$1) AND status='PENDING'",[id])
    await db.query('UPDATE break_room_participants SET left_at=now() WHERE user_id=$1 AND left_at IS NULL',[id])
    const closed = await db.query(
      `UPDATE break_rooms r SET closed_at=now() WHERE closed_at IS NULL AND expires_at>now()
       AND (host_id=$1 OR (EXISTS (SELECT FROM break_room_participants WHERE room_id=r.id AND user_id=$1)
       AND NOT EXISTS (SELECT FROM break_room_participants WHERE room_id=r.id AND left_at IS NULL AND role='SPEAKER'))) RETURNING id`,[id])
    return closed.rows
  })
  disconnect(id)
  for(const room of rooms) closeRoom(room.id)
  await statusChanged(req,null)
  send(res,{deactivated:true})
})
