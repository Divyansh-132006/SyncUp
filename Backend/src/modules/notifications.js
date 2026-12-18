import { Router } from 'express'
import { z } from 'zod'
import { pool } from '../db/index.js'
import { digest, seal, reveal } from '../identity.js'
import { ApiError, send } from '../middleware/http.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { inboxChanged } from '../events.js'

export const notifications = Router()
const groups = `WITH ranked AS (
  SELECT id,kind,target,display_name,avatar_url,created_at,
    count(*) OVER g AS total, bool_or(read_at IS NULL) OVER g AS unread,
    row_number() OVER (PARTITION BY kind,group_id ORDER BY created_at DESC,id DESC) AS position
  FROM visible_inbox WHERE recipient=$1
  WINDOW g AS (PARTITION BY kind,group_id)
)`

notifications.get('/', async (req,res) => {
  const {limit} = z.object({limit:z.coerce.number().int().min(1).max(500).default(40)}).strict().parse(req.query)
  const {rows} = await pool.query(groups+`
    SELECT id,kind,target,display_name,avatar_url,created_at,total::int,unread,
      (count(*) FILTER (WHERE unread) OVER ())::int AS badge
    FROM ranked WHERE position=1 ORDER BY created_at DESC,id DESC LIMIT $2`,[req.userId,limit])
  send(res,{unread:rows[0]?.badge ?? 0,items:rows.map(({badge,...item})=>item)})
})

notifications.post('/read', async (req,res) => {
  const input = z.union([z.object({id:z.string().uuid()}).strict(),z.object({all:z.literal(true)}).strict()]).parse(req.body)
  const {rows} = await pool.query(`
    UPDATE notifications n SET read_at=coalesce(n.read_at,now())
    FROM visible_inbox v WHERE v.recipient=$1 AND n.recipient=$1 AND n.id=v.id
    AND ($2::uuid IS NULL OR EXISTS (
      SELECT FROM visible_inbox picked WHERE picked.recipient=$1 AND picked.id=$2
      AND picked.kind=v.kind AND picked.group_id=v.group_id
      AND (v.created_at,v.id)<=(picked.created_at,picked.id))) RETURNING n.id`,[req.userId,input.id ?? null])
  if (!rows.length && input.id) throw new ApiError(404,'UNAVAILABLE','This activity is no longer available.')
  inboxChanged(req.userId)
  send(res,{ok:true})
})

notifications.post('/device', rateLimit(10), async (req,res) => {
  const {token,enabled} = z.object({
    token:z.string().regex(/^(Expo|Exponent)PushToken\[[a-zA-Z0-9_-]{10,200}\]$/),enabled:z.boolean()
  }).strict().parse(req.body)
  const key = digest('push',token)
  if (enabled) {
    if (!process.env.EXPO_ACCESS_TOKEN) throw new ApiError(503,'PUSH_DISABLED','Device alerts are not configured yet.')
    const {rows} = await pool.query(`INSERT INTO push_devices(token_key,encrypted_token,user_id) VALUES ($1,$2,$3)
      ON CONFLICT(token_key) DO UPDATE SET user_id=$3,encrypted_token=$2,updated_at=now()
      WHERE push_devices.user_id=$3 OR push_devices.updated_at<=now()-interval '7 days'
      RETURNING token_key`,
      [key,seal(token,'push'),req.userId])
    if (!rows.length) throw new ApiError(409,'DEVICE_IN_USE','Disable alerts on your previous account first.')
  } else {
    await pool.query('DELETE FROM push_devices WHERE token_key=$1 AND user_id=$2',[key,req.userId])
  }
  send(res,{ok:true})
})

// Only the HTTP server starts delivery. Claim committed rows once, then recheck visibility.
export async function dispatch() {
  const {rows} = await pool.query(`WITH batch AS (
    SELECT id FROM notifications WHERE NOT dispatched ORDER BY created_at LIMIT 200 FOR UPDATE SKIP LOCKED
  ) UPDATE notifications SET dispatched=true FROM batch WHERE notifications.id=batch.id RETURNING notifications.id`)
  if (!rows.length) return false
  const ids = rows.map(r=>r.id)
  const eligible = `SELECT DISTINCT recipient FROM visible_inbox WHERE id=ANY($1::uuid[])
    AND read_at IS NULL AND created_at>now()-interval '5 minutes'`
  const {rows:users} = await pool.query(eligible,[ids])
  for (const {recipient} of users) inboxChanged(recipient)
  if (users.length && process.env.EXPO_ACCESS_TOKEN) {
    const devices = await pool.query(`UPDATE push_devices SET last_sent=now()
      WHERE user_id IN (${eligible}) AND updated_at>now()-interval '7 days'
      AND (last_sent IS NULL OR last_sent<now()-interval '1 minute')
      RETURNING token_key,encrypted_token`,[ids])
    for (let i=0;i<devices.rows.length;i+=100) {
      const batch=devices.rows.slice(i,i+100)
      const response=await fetch('https://exp.host/--/api/v2/push/send',{
        method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.EXPO_ACCESS_TOKEN},
        body:JSON.stringify(batch.map(device=>({
          to:reveal(device.encrypted_token,'push'),title:'SyncUp',body:'You have new activity.',
          channelId:'activity',ttl:300
        })))
      })
      if (!response.ok) throw Error('Push service unavailable')
      const {data}=await response.json()
      const invalid=batch.filter((_,j)=>data[j]?.details?.error==='DeviceNotRegistered')
      if (invalid.length) await pool.query('DELETE FROM push_devices WHERE token_key=ANY($1::text[])',[invalid.map(d=>d.token_key)])
    }
  }
  return rows.length===200
}

let active=false, pending=false, cleanup=0
export async function scheduleDelivery() {
  pending=true
  if (active) return
  active=true
  try {
    while (pending) {
      pending=false
      if (await dispatch()) pending=true
    }
    if (Date.now()>cleanup) {
      await pool.query("DELETE FROM notifications WHERE created_at<=now()-interval '30 days'")
      await pool.query("DELETE FROM push_devices WHERE updated_at<=now()-interval '7 days'")
      cleanup=Date.now()+86400000
    }
  } catch {
    console.error('Notification delivery failed. Check the inbox and push configuration.')
  } finally { active=false; if (pending) void scheduleDelivery() }
}
