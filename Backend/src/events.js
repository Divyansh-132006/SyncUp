import { pool } from './db/index.js'

const clients = new Set()
const expiryTimers = new Map()

function write(client,frame) {
  const { res,expires } = client
  if (res.destroyed || res.writableEnded) return
  if (Date.now() >= expires) return res.end()
  if (!res.write(frame)) res.destroy()
}

export function stream(req,res) {
  res.set({
    'Content-Type':'text/event-stream',
    'Cache-Control':'private, no-cache, no-transform',
    'X-Accel-Buffering':'no'
  })
  const client = { res, user:req.userId, expires:req.tokenExpiresAt }
  clients.add(client)
  const heartbeat = setInterval(() => write(client,': heartbeat\n\n'),20000)
  const expiry = setTimeout(() => res.end(),Math.max(0,client.expires-Date.now()))
  res.once('close',() => {
    clients.delete(client)
    clearInterval(heartbeat)
    clearTimeout(expiry)
  })
  write(client,': connected\n\n')
}

// Send identifiers only. REST remains authoritative for content and permissions.
function publish(event,data,allowed) {
  const frame = 'event: '+event+'\ndata: '+JSON.stringify({ ok:true,data })+'\n\n'
  for (const client of clients) {
    if (allowed(client.user)) write(client,frame)
  }
}

export function inboxChanged(recipient) {
  publish('inbox.changed',{},id => id===recipient)
}

export function direct(event,row) {
  publish(event,{ id:row.id,sender_id:row.sender_id,recipient_id:row.recipient_id },
    id => id===row.sender_id || id===row.recipient_id)
}

export async function statusChanged(req,expires_at) {
  if (!clients.size) return
  try {
    const { rows } = await pool.query('SELECT peer_id FROM blocked_pairs WHERE viewer_id=$1',[req.userId])
    const blocked = new Set(rows.map(row => row.peer_id))
    publish('status.updated',{ user_id:req.userId,expires_at },id => !blocked.has(id))
  } catch {
    // The write already committed. Drop this notification if visibility is unknown.
    console.error(JSON.stringify({ request_id:req.id,code:'STATUS_EVENT_FAILED' }))
  }
}

export function roomEvent(event,room_id) {
  publish(event,{ room_id },() => true)
}

export function closeRoom(id) {
  clearTimeout(expiryTimers.get(id))
  expiryTimers.delete(id)
  roomEvent('break.closed',id)
}

export function roomCreated(room) {
  roomEvent('break.joined',room.id)
  const timer = setTimeout(() => closeRoom(room.id),Math.max(0,new Date(room.expires_at)-Date.now()))
  expiryTimers.set(room.id,timer.unref())
}

export function disconnect(userId) {
  for (const client of clients) {
    if (client.user === userId) {
      clients.delete(client)
      client.res.end()
    }
  }
}
