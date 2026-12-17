import { roomCreated, roomEvent, closeRoom } from '../../events.js'
import { Router } from 'express'
import { z } from 'zod'
import { pool, transaction } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { one, uuid } from '../social.js'

export const breaks = Router()
const create = z.object({
  topic: field(120),
  max_participants: z.number().int().min(1).max(20).default(12)
}).strict()
const join = z.object({ role: z.enum(['SPEAKER','LISTENER']).default('LISTENER') }).strict()

function enter(db, roomId, userId, role) {
  return one(`INSERT INTO break_room_participants(room_id,user_id,role) VALUES ($1,$2,$3)
    ON CONFLICT(room_id,user_id) DO UPDATE SET left_at=NULL,joined_at=now(),role=excluded.role
    RETURNING *`, [roomId,userId,role],db)
}

breaks.post('/', async (req,res) => {
  const { topic,max_participants } = create.parse(req.body)
  const room = await transaction(async db => {
    const row = await one('INSERT INTO break_rooms(host_id,topic,max_participants) VALUES ($1,$2,$3) RETURNING *',
      [req.userId,topic,max_participants],db)
    await enter(db,row.id,req.userId,'SPEAKER')
    return row
  })
  roomCreated(room)
  send(res,room,201)
})

breaks.get('/', async (req,res) => {
  const { rows } = await pool.query(
    `SELECT r.*, ceil(extract(epoch FROM r.expires_at-now()))::int AS remaining_seconds,
       (SELECT count(*)::int FROM break_room_participants WHERE room_id=r.id AND left_at IS NULL) AS participant_count
     FROM break_rooms r WHERE r.closed_at IS NULL AND r.expires_at>now()
     ORDER BY r.created_at DESC,r.id`)
  send(res,rows)
})

// Serialize joins and departures so capacity and last-speaker checks see committed changes.
function withRoom(req,work) {
  const id = uuid.parse(req.params.id)
  return transaction(async db => {
    const room = await one('SELECT * FROM break_rooms WHERE id=$1 FOR UPDATE',[id],db)
    return work(db,room)
  })
}

breaks.post('/:id/join', async (req,res) => {
  const { role } = join.parse(req.query)
  const participant = await withRoom(req,async (db,room) => {
    const state = await one(
      `SELECT clock_timestamp() >= $2::timestamptz AS expired, count(*)::int AS total,
       bool_or(user_id=$3) AS joined FROM break_room_participants WHERE room_id=$1 AND left_at IS NULL`,
      [room.id,room.expires_at,req.userId],db)
    if (room.closed_at || state.expired) throw new ApiError(410,'ROOM_ENDED','Room closed or expired')
    if (state.joined) throw new ApiError(409,'ALREADY_JOINED','Already in room')
    if (state.total >= room.max_participants) throw new ApiError(409,'ROOM_FULL','Room is full')
    return enter(db,room.id,req.userId,role)
  })
  roomEvent('break.joined',participant.room_id)
  send(res,participant)
})

breaks.post('/:id/leave', async (req,res) => {
  const { participant,closed } = await withRoom(req,async (db,room) => {
    const row = await one(
      'UPDATE break_room_participants SET left_at=now() WHERE room_id=$1 AND user_id=$2 AND left_at IS NULL RETURNING *',
      [room.id,req.userId],db)
    const result = await db.query(
      `UPDATE break_rooms SET closed_at=now() WHERE id=$1 AND closed_at IS NULL AND expires_at>now()
       AND NOT EXISTS (SELECT FROM break_room_participants WHERE room_id=$1 AND left_at IS NULL AND role='SPEAKER') RETURNING id`,
      [room.id])
    return { participant:row,closed:result.rows.length>0 }
  })
  roomEvent('break.left',participant.room_id)
  if (closed) closeRoom(participant.room_id)
  send(res,participant)
})

breaks.delete('/:id',async(req,res)=>{
  const id=await withRoom(req,async(db,room)=>{
    if(room.host_id!==req.userId)throw new ApiError(403,'HOST_ONLY','Only the host can end this room')
    const result=await db.query('UPDATE break_rooms SET closed_at=now() WHERE id=$1 AND closed_at IS NULL AND expires_at>clock_timestamp() RETURNING id',[room.id])
    if(!result.rows.length)throw new ApiError(410,'ROOM_ENDED','Room closed or expired')
    await db.query('UPDATE break_room_participants SET left_at=now() WHERE room_id=$1 AND left_at IS NULL',[room.id])
    return room.id
  })
  closeRoom(id)
  send(res,{closed:true})
})
