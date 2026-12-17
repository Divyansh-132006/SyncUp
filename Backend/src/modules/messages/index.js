import { direct } from '../../events.js'
import { checkPair } from '../safety/index.js'
import { Router } from 'express'
import { z } from 'zod'
import { transaction } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { one, peer, uuid } from '../social.js'

export const messages = Router()
const message = z.object({ body: field(1000) }).strict()

function thread(req, work) {
  const ids = [req.userId,peer(req.params.peerUserId,req.userId)]
  return transaction(async db => {
    await checkPair(ids,db)
    await one('SELECT id FROM users WHERE id=$1 AND deactivated_at IS NULL',[ids[1]],db)
    const { rows } = await db.query(
      `SELECT id FROM connection_pings WHERE status IN ('PENDING','ACCEPTED')
       AND ((sender_id=$1 AND recipient_id=$2) OR (sender_id=$2 AND recipient_id=$1)) FOR SHARE`,ids)
    if (!rows.length) throw new ApiError(403,'NO_THREAD','An active ping or connection is required')
    return work(db,ids)
  })
}

messages.get('/:peerUserId', async (req,res) => {
  const result = await thread(req, async (db,ids) => {
    const { rows } = await db.query(
      `SELECT id,sender_id,recipient_id,body,read_at,created_at FROM direct_messages WHERE (sender_id=$1 AND recipient_id=$2 AND NOT hidden_by_sender)
       OR (sender_id=$2 AND recipient_id=$1) ORDER BY created_at,id`,ids)
    return rows
  })
  send(res,result)
})

messages.post('/:peerUserId', async (req,res) => {
  const { body } = message.parse(req.body)
  const result = await thread(req, (db,ids) => one(
    'INSERT INTO direct_messages(sender_id,recipient_id,body) VALUES ($1,$2,$3) RETURNING id,sender_id,recipient_id,body,read_at,created_at',
    [...ids,body],db))
  direct('dm.new',result)
  send(res,result,201)
})

messages.delete('/:messageId',async(req,res)=>{
  const id=uuid.parse(req.params.messageId)
  const row=await one('SELECT sender_id FROM direct_messages WHERE id=$1',[id])
  if(row.sender_id!==req.userId) throw new ApiError(403,'SENDER_ONLY','Only sent messages can be hidden')
  await one('UPDATE direct_messages SET hidden_by_sender=true WHERE id=$1 AND sender_id=$2 AND NOT hidden_by_sender RETURNING id',[id,req.userId])
  send(res,{hidden:true})
})
