import { seal, digest, reveal } from '../src/identity.js'
import jwt from 'jsonwebtoken'
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'

import { migrate } from '../src/db/migrations.js'

process.env.IDENTITY_KEY = randomBytes(32).toString('hex')
function migrationClient(db) {
  return { query: (sql,params) => params || /^SELECT/i.test(sql) ? db.query(sql,params) : db.exec(sql) }
}

test('fresh migration and repeat run', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.transaction(tx => migrate(migrationClient(tx)))
  await db.transaction(tx => migrate(migrationClient(tx)))
  await db.query('SELECT id FROM direct_messages')
})

test('Parts 1-3 HTTP workflow', async t => {
  process.env.DATABASE_URL = 'postgres://localhost/unused'
  process.env.JWT_SECRET = randomBytes(32).toString('hex')
  process.env.CORS_ORIGINS = 'https://sync.example,http://localhost:8081'
  process.env.PORT = '3000'
  const { pool } = await import('../src/db/index.js')
  const { app } = await import('../src/app.js')
  const db = new PGlite()
  t.after(async () => { await db.close(); await pool.end() })
  await db.exec(await readFile(new URL('../src/db/migrations/001_init.sql', import.meta.url),'utf8'))
  // Embedded PostgreSQL has one connection. Queue whole transactions.
  let tail = Promise.resolve()
  pool.connect = async () => {
    const previous = tail
    let release
    tail = new Promise(resolve => { release = resolve })
    await previous
    return { query: db.query.bind(db), release }
  }
  pool.query = async (...args) => {
    const client = await pool.connect()
    try { return await client.query(...args) } finally { client.release() }
  }
  const password = 'test-password'
  await db.query(`INSERT INTO users(email,handle,password_hash,display_name,role_type,vouch_quota)
    VALUES ('first@example.org','first',$1,'First','EMPLOYEE',1)`, [await bcrypt.hash(password, 4)])
  await db.transaction(tx => migrate(migrationClient(tx)))
  const stored = (await db.query('SELECT email FROM users')).rows[0].email
  assert.ok(!stored.includes('@'))
  assert.equal(reveal(stored),'first@example.org')
  assert.throws(()=>reveal(stored+'00'))
  const server = app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(() => server.close())
  async function call(method,path,status,body,token) {
    const headers = { 'Content-Type':'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    const res = await fetch('http://127.0.0.1:' + server.address().port + path,
      {method,headers,body:JSON.stringify(body)})
    const json = await res.json()
    console.log(method,path,res.status)
    assert.ok([status].flat().includes(res.status), JSON.stringify(json.error))
    assert.equal(json.ok,res.ok)
    if (!res.ok) assert.ok(json.error.code && json.error.message)
    assert.ok(!JSON.stringify(json).includes('password_hash'))
    return json.data
  }
  await call('GET','/health',200)
  const base = 'http://127.0.0.1:'+server.address().port
  const origin = 'https://sync.example'
  const preflight = value => fetch(base+'/api/events',{
    method:'OPTIONS',headers:{Origin:value,'Access-Control-Request-Method':'GET',
      'Access-Control-Request-Headers':'authorization'}
  })
  const allowed = await preflight(origin)
  assert.equal(allowed.status,204)
  assert.equal(allowed.headers.get('access-control-allow-origin'),origin)
  assert.match(allowed.headers.get('access-control-allow-headers'),/Authorization/)
  const denied = await preflight('https://sync.example.invalid')
  assert.equal(denied.status,403)
  assert.equal(denied.headers.get('access-control-allow-origin'),null)
  const ready = await fetch(base+'/ready',{headers:{'X-Request-ID':'probe-1'}})
  assert.equal(ready.headers.get('x-request-id'),'probe-1')
  assert.equal(ready.status,200)
  assert.equal((await ready.json()).data.db,'ok')
  const log = t.mock.method(console,'error',() => {})
  const query = pool.query
  try {
    pool.query = async () => { throw new Error('private-db-value') }
    const failure = await fetch(base+'/ready?token=private-db-value')
    assert.equal(failure.status,503)
    const requestId = failure.headers.get('x-request-id')
    assert.ok(requestId)
    const json = await failure.json()
    assert.equal(json.error.code,'DB_UNAVAILABLE')
    assert.ok(!JSON.stringify(json).includes('private-db-value'))
    assert.deepEqual(JSON.parse(log.mock.calls[0].arguments[0]),{
      request_id:requestId,method:'GET',status:503,code:'DB_UNAVAILABLE'
    })
  } finally {
    pool.query = query
    log.mock.restore()
  }
  const login = '/api/auth/login'
  const me = '/api/users/me'
  const requests = '/api/vouch/requests'
  const register = '/api/auth/register'
  await call('GET',requests,401)
  const {access_token: token,refresh_token} = await call('POST',login,200,{handle:'first',password})
  await call('GET',me,401,undefined,refresh_token)
  const renew = '/api/auth/refresh'
  await call('POST',renew,400,{})
  await call('POST',renew,400,{refresh_token:42})
  for (const bad of [token,'invalid',jwt.sign({type:'refresh',sub:'11111111-1111-4111-8111-111111111111'},
    process.env.JWT_SECRET,{expiresIn:'1m'}),jwt.sign({type:'refresh',sub:jwt.decode(token).sub},
    process.env.JWT_SECRET,{expiresIn:-1})]) {
    await call('POST',renew,401,{refresh_token:bad})
  }
  const renewed = await call('POST',renew,200,{refresh_token})
  assert.notEqual(renewed.access_token,token)
  assert.equal((await call('GET',me,200,undefined,renewed.access_token)).id,jwt.decode(token).sub)
  await call('GET','/api/events',401)
  await call('GET','/api/events',401,undefined,refresh_token)
  const application = {applicant_name:'Sam',applicant_email:'sam@example.org',
    profile_link:'https://example.org/sam',track:'Design',role_type:'STUDENT'}
  const submit = email => call('POST','/api/vouch/request',201,{...application,applicant_email:email})
  const first = await submit(application.applicant_email)
  const second = await submit('other@example.org')
  assert.equal((await call('GET',requests,200,undefined,token)).length,2)
  const approve = (id,status) => call('POST',requests+'/'+id+'/approve',status,{},token)
  const results = await Promise.all([first,second].map(a => approve(a.id,[200,403])))
  assert.equal(results.filter(Boolean).length,1)
  const winner = results.find(Boolean)
  await approve(winner.id,409)
  assert.equal((await call('GET',me,200,undefined,token)).vouch_quota,0)
  assert.equal((await call('GET',requests,200,undefined,token)).length,1)
  const input = {invite_code:winner.invite_code,email:winner.id===first.id?application.applicant_email:'other@example.org',
    password,display_name:'Sam',handle:'sam',role_type:'STUDENT'}
  await call('POST',register,409,{...input,handle:'first'})
  const registrations = await Promise.all([1,2].map(() => call('POST',register,[201,400],input)))
  assert.equal(registrations.filter(Boolean).length,1)
  const sam = await call('POST',login,200,{email:input.email.toUpperCase(),password})
  assert.equal(sam.user.vouch_quota,3)
  await call('PATCH',me,400,{vouch_quota:9},sam.access_token)
  await call('PATCH',me,400,{bio:'x'.repeat(161)},sam.access_token)
  const changes = {display_name:'Samuel',bio:'Hello',role_type:'EMPLOYEE',role_badge:'Engineer',track:'Web'}
  await call('PATCH',me,200,changes,sam.access_token)
  const saved = await call('GET',me,200,undefined,sam.access_token)
  for (const key of Object.keys(changes)) assert.equal(saved[key],changes[key])

  const api = (method,path,status,body,auth = token) => call(method,'/api/'+path,status,body,auth)
  const get = (path,auth,status = 200) => api('GET',path,status,undefined,auth)
  const post = (path,body,auth,status = 201) => api('POST',path,status,body,auth)
  const other = sam.access_token
  for (const route of ['posts','circles','connections','messages/'+saved.id]) {
    await call('GET','/api/'+route,401)
  }

  await call('GET','/api/notifications',401)
  const inbox = auth => get('notifications',auth)
  const device = {token:'ExponentPushToken[isolated_test_device]',enabled:true}
  process.env.EXPO_ACCESS_TOKEN=''
  await post('notifications/device',device,token,503)
  process.env.EXPO_ACCESS_TOKEN='mock'
  await post('notifications/device',device,token,200)
  await post('notifications/device',device,other,409)
  assert.ok(!(await db.query('SELECT encrypted_token FROM push_devices')).rows[0].encrypted_token.includes('isolated'))
  await post('notifications/device',{...device,enabled:false},other,200)
  assert.equal((await db.query('SELECT * FROM push_devices')).rows.length,1)
  await post('notifications/device',{...device,enabled:false},token,200)
  process.env.EXPO_ACCESS_TOKEN=''
  await post('notifications/read',{all:true},token,200)
  const circle = await post('circles',{slug:'design',name:'Design Lab',description:'Sketches'})
  assert.equal((await get('circles?q=DES')).at(0).joined,true)
  assert.deepEqual(await get('circles?q=unknown'),[])
  const room = 'circles/design/'
  const board = room+'board'
  await get(board,other,403)
  const note = await post(board,{kind:'QUESTION',content:'Feedback?'})
  assert.equal(Date.parse(note.expires_at)-Date.parse(note.created_at),86400000)
  await post(room+'join',{},other,200)
  assert.equal((await get(board,other))[0].id,note.id)
  await db.query("UPDATE circle_board_items SET expires_at=now()-interval '1 second' WHERE id=$1",[note.id])
  assert.deepEqual(await get(board),[])
  await post(board,{kind:'NOTE',content:'x'.repeat(281)},other,400)

  await api('PATCH','users/me',200,{role_type:'STUDENT'},other)
  const local = await post('posts',{body:'Sketch',circle_id:circle.id},other)
  assert.ok((await inbox(token)).items.some(i=>i.kind==='circle' && i.target===local.id))
  assert.ok(!(await inbox(other)).items.some(i=>i.target===local.id))
  const poll = await post('posts',{body:'Pick one',poll_question:'Which?',poll_options:['A','B'],duration_hours:1})
  const repost = await post('posts',{repost_of_id:poll.id})
  assert.equal(repost.repost_of_id,poll.id)
  await post('posts',{body:'x'.repeat(401)},other,400)
  await post('posts',{body:'test',poll_options:['one']},other,400)
  assert.equal((await get('posts?tab=cross_role&limit=1&offset=0'))[0].id,local.id)
  assert.deepEqual((await get('posts?tab=my_circles')).map(p => p.id),[local.id])
  await post(room+'leave',{},other,200)
  await get('posts/'+local.id,other,404)
  await post('posts',{circle_id:circle.id,body:'test'},other,403)
  assert.equal((await get('posts?tab=for_you',other)).length,2)
  const path = 'posts/'+poll.id
  for (const upvoted of [true,false]) {
    assert.deepEqual(await post(path+'/upvote',{},other,200),{upvoted,upvote_count:Number(upvoted)})
    assert.equal((await inbox(token)).items.some(i=>i.kind==='like'),upvoted)
  }
  const cast = (index,status = 200) => post(path+'/vote',{option_id:poll.poll_options[index].id},other,status)
  assert.deepEqual((await cast(0)).poll_options.map(o => o.vote_count),[1,0])
  assert.deepEqual((await cast(1)).poll_options.map(o => o.vote_count),[0,1])
  await db.query('UPDATE posts SET poll_closes_at=now() WHERE id=$1',[poll.id])
  await cast(0,409)
  const parent = await post(path+'/replies',{body:'Why?'})
  const child = {body:'Because',parent_reply_id:parent.id}
  await post(path+'/replies',child,other)
  await post('posts/'+repost.id+'/replies',child,other,404)
  const replyAlert = (await inbox(token)).items.find(i=>i.kind==='reply')
  assert.equal(replyAlert.target,poll.id)
  assert.equal(replyAlert.unread,true)
  assert.ok(!(await inbox(other)).items.some(i=>i.id===replyAlert.id))
  await post('notifications/read',{id:replyAlert.id},other,404)
  await post('notifications/read',{id:replyAlert.id,recipient:saved.id},token,400)
  assert.ok((await inbox(token)).items.find(i=>i.id===replyAlert.id).unread)
  await post('notifications/read',{id:replyAlert.id},token,200)
  assert.ok(!(await inbox(token)).items.find(i=>i.id===replyAlert.id).unread)
  const { dispatch } = await import('../src/modules/notifications.js')
  await dispatch()
  const detail = await get(path)
  assert.equal(detail.replies.length,2)
  assert.ok(detail.replies.some(r => r.parent_reply_id===parent.id))
  assert.equal(detail.poll_options[1].vote_count,1)

  const firstId = (await get('users/me')).id
  const dm = 'messages/'+saved.id
  const reverse = 'messages/'+firstId
  const ping = 'connections/ping'
  await get(dm,token,403)
  await post(dm,{body:'Hi'},token,403)
  await post(ping,{recipient_id:firstId},token,400)
  const pending = await post(ping,{recipient_id:saved.id,context_note:'Design'})
  assert.ok((await inbox(other)).items.some(i=>i.kind==='ping'))
  assert.equal((await get('connections')).outgoing[0].id,pending.id)
  assert.equal((await get('connections',other)).incoming[0].id,pending.id)
  await post(ping,{recipient_id:saved.id},token,409)
  const respond = (id,status,auth,code) => api('PATCH','connections/pings/'+id,code,{status},auth)
  await respond(pending.id,'ACCEPTED',token,403)
  await post(dm,{body:'Hello'})
  const activity=await inbox(other)
  assert.ok(activity.items.some(i=>i.kind==='dm'))
  assert.ok(!JSON.stringify(activity).includes('Hello'))
  assert.equal((await get(reverse,other))[0].body,'Hello')
  await respond(pending.id,'IGNORED',other,200)
  await get(dm,token,403)
  const incoming = await post(ping,{recipient_id:firstId},other)
  await respond(incoming.id,'ACCEPTED',token,200)
  assert.ok((await inbox(other)).items.some(i=>i.kind==='accepted'))
  await respond(incoming.id,'IGNORED',token,409)
  assert.equal((await get('connections')).accepted[0].peer_id,saved.id)
  await post(reverse,{body:'Welcome'},other)
  assert.deepEqual((await get(dm)).map(m => m.body),['Hello','Welcome'])
  await post(dm,{body:'x'.repeat(1001)},token,400)

  for (const route of ['breaks','status']) await call('GET','/api/'+route,401)
  await call('POST','/api/safety/block/'+saved.id,401)
  const roomInfo = await post('breaks',{topic:'Coffee'})
  const roomPath = 'breaks/'+roomInfo.id
  assert.equal(roomInfo.max_participants,12)
  assert.equal(Date.parse(roomInfo.expires_at)-Date.parse(roomInfo.created_at),300000)
  const [active] = await get('breaks')
  assert.equal(active.participant_count,1)
  assert.ok(active.remaining_seconds>0 && active.remaining_seconds<=300)
  await post(roomPath+'/join',{},token,409)
  assert.equal((await post(roomPath+'/join',{},other,200)).role,'LISTENER')
  await post(roomPath+'/leave',{},other,200)
  assert.equal((await post(roomPath+'/join?role=SPEAKER',{},other,200)).role,'SPEAKER')
  await post(roomPath+'/leave',{},token,200)
  assert.equal((await get('breaks'))[0].participant_count,1)
  await post(roomPath+'/leave',{},other,200)
  await post(roomPath+'/join',{},token,410)
  const full = await post('breaks',{topic:'Quick chat',max_participants:1})
  await post('breaks/'+full.id+'/join',{},other,409)
  await db.query('UPDATE break_rooms SET expires_at=now() WHERE id=$1',[full.id])
  await post('breaks/'+full.id+'/join',{},other,410)
  assert.deepEqual(await get('breaks'),[])

  const checkIn = (body,code = 200) => api('PUT','status/me',code,body,other)
  const studying = { mode:'STUDY',label:'Exam prep',location_hint:'Library' }
  await checkIn({...studying,duration_minutes:14},400)
  await checkIn({...studying,duration_minutes:241},400)
  const live = await checkIn(studying)
  assert.equal(Date.parse(live.expires_at)-Date.parse(live.updated_at),3600000)
  const updated = await checkIn({mode:'OPEN',label:'Say hi',duration_minutes:15})
  assert.equal(Date.parse(updated.expires_at)-Date.parse(updated.updated_at),900000)
  assert.deepEqual(await get('status?mode=STUDY'),[])
  assert.equal((await get('status?mode=OPEN'))[0].user_id,saved.id)
  await db.query('UPDATE live_statuses SET expires_at=now() WHERE user_id=$1',[saved.id])
  assert.deepEqual(await get('status'),[])
  await checkIn(studying)

  const block = 'safety/block/'
  const report = 'safety/report/'
  await post(block+firstId,{},token,400)
  await post(report+firstId,{reason:'Self'},token,400)
  await post(report+saved.id,{reason:'x'.repeat(241)},token,400)
  assert.ok((await post(report+saved.id,{reason:'Spam'})).id)
  const publicPost = await post('posts',{body:'Public'},other)
  await post(block+saved.id,{},token,200)
  assert.equal((await inbox(other)).items.length,0)
  assert.equal((await inbox(token)).items.length,0)
  assert.deepEqual(await get('status'),[])
  assert.ok(!(await get('posts')).some(p => p.author_id===saved.id))
  assert.ok(!(await get('posts',other)).some(p => p.author_id===firstId))
  await get('posts/'+publicPost.id,token,404)
  assert.deepEqual((await get('connections')).accepted,[])
  await post(ping,{recipient_id:saved.id},token,403)
  await post(ping,{recipient_id:firstId},other,403)
  await respond(incoming.id,'IGNORED',token,403)
  await get(dm,token,403)
  await get(reverse,other,403)
  await post(reverse,{body:'Hello'},other,403)
  await post(dm,{body:'Hello'},token,403)
  await api('DELETE',block+saved.id,200)
  assert.equal((await get(dm)).length,2)
  assert.equal((await get('status')).length,1)
  assert.ok((await get('posts')).some(p => p.id===publicPost.id))
  await api('DELETE','status/me',200,undefined,other)
  assert.deepEqual(await get('status'),[])

  // Check delivery through actual HTTP streams, including isolation from a third user.
  const { session } = await import('../src/middleware/auth.js')
  const outsider = await db.query(`INSERT INTO users(email,handle,password_hash,display_name,role_type,email_key)
    SELECT $2,'observer',password_hash,'Observer','STUDENT',$3 FROM users WHERE id=$1 RETURNING id`,[firstId,seal('observer@example.org'),digest('users','observer@example.org')])
  const observer = session(outsider.rows[0]).access_token
  const streams = new AbortController()
  async function subscribe(access) {
    const res = await fetch(base+'/api/events',{
      headers:{Authorization:'Bearer '+access,Origin:origin},
      signal:AbortSignal.any([streams.signal,AbortSignal.timeout(10000)])
    })
    assert.equal(res.status,200)
    assert.match(res.headers.get('content-type'),/^text\/event-stream/)
    assert.equal(res.headers.get('access-control-allow-origin'),origin)
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer = ''
    return async expected => {
      for (;;) {
        while (!buffer.includes('\n\n')) {
          const chunk = await reader.read()
          assert.ok(!chunk.done)
          buffer += chunk.value
        }
        const end = buffer.indexOf('\n\n')
        const frame = buffer.slice(0,end)
        buffer = buffer.slice(end+2)
        if (frame.startsWith(':')) continue
        const [event,line] = frame.split('\n')
        assert.equal(event,'event: '+expected)
        const payload = JSON.parse(line.slice(6))
        assert.equal(payload.ok,true)
        return payload.data
      }
    }
  }
  try {
    const next = await subscribe(other)
    const unrelated = await subscribe(renewed.access_token)
    const newPing = await post(ping,{recipient_id:saved.id},observer)
    assert.equal((await next('connection.ping')).id,newPing.id)
    const message = await post(dm,{body:'Private'},observer)
    assert.equal((await next('dm.new')).id,message.id)
    await post(block+firstId,{},other,200)
    await api('PUT','status/me',200,studying,token)
    assert.equal((await unrelated('status.updated')).user_id,firstId)
    await api('DELETE',block+firstId,200,undefined,other)
    await api('DELETE','status/me',200)
    assert.equal((await next('status.updated')).expires_at,null)
    const liveRoom = await post('breaks',{topic:'Events'})
    const eventsPath = 'breaks/'+liveRoom.id
    await post(eventsPath+'/join',{},other,200)
    await post(eventsPath+'/leave',{},other,200)
    await post(eventsPath+'/leave',{},token,200)
    for (const event of ['break.joined','break.joined','break.left','break.left','break.closed']) {
      assert.equal((await next(event)).room_id,liveRoom.id)
    }
  } finally {
    streams.abort()
  }

  // Authenticated uploads, ownership, real decoding and visibility.
  const upload = 'uploads/image'
  const sharp = (await import('sharp')).default
  const sample = sharp({ create:{ width:8,height:6,channels:3,background:'#E08A1E' } })
  const png = { mime_type:'image/png',base64:(await sample.png().toBuffer()).toString('base64') }
  await call('POST','/api/'+upload,401,png)
  await post(upload,{...png,mime_type:'image/jpeg'},token,400)
  await post(upload,{...png,mime_type:'image/gif'},token,400)
  await post(upload,{...png,base64:'YWJjZA=='},token,400)
  await post(upload,{...png,base64:Buffer.alloc(5242881).toString('base64')},token,413)
  const {url} = await post(upload,png)
  await call('GET',url,401)
  await call('GET',url,404,undefined,other)
  await api('PATCH','users/me',400,{avatar_url:url},other)
  await api('PATCH','users/me',400,{avatar_url:'https://example.org/photo'})
  assert.equal((await api('PATCH','users/me',200,{avatar_url:url})).avatar_url,url)
  assert.equal((await get('users/me')).avatar_url,url)
  assert.equal((await get('connections',other)).accepted[0].avatar_url,url)
  const asset = await fetch(base+url,{headers:{Authorization:'Bearer '+other}})
  assert.equal(asset.status,200)
  assert.equal(asset.headers.get('content-type'),'image/jpeg')
  assert.equal((await sharp(Buffer.from(await asset.arrayBuffer())).metadata()).width,8)
  const jpeg = await post(upload,{mime_type:'image/jpeg',base64:(await sample.jpeg().toBuffer()).toString('base64')})
  await post('posts',{image_url:jpeg.url},other,400)
  const photo = await post('posts',{image_url:jpeg.url})
  assert.equal(photo.image_url,jpeg.url)
  assert.equal((await get('posts/'+photo.id,other)).avatar_url,url)
  assert.equal((await get('posts',other)).find(p=>p.id===photo.id).image_url,jpeg.url)
  assert.match((await call('GET',jpeg.url+'?format=json',200,undefined,other)).uri,/^data:image\/jpeg;base64,/)
  const privatePhoto = await post(upload,{mime_type:'image/webp',base64:(await sample.webp().toBuffer()).toString('base64')})
  await post('posts',{circle_id:circle.id,image_url:privatePhoto.url})
  await call('GET',privatePhoto.url,404,undefined,other)
  await post(block+saved.id,{},token,200)
  await call('GET',jpeg.url,404,undefined,other)
  await api('DELETE',block+saved.id,200)
  assert.equal((await api('PATCH','users/me',200,{avatar_url:null})).avatar_url,null)
  await call('GET',url,404,undefined,other)

  const del = (path,auth=token,code=200,body) => api('DELETE',path,code,body,auth)
  const prefsPath='users/me/preferences'
  await call('DELETE','/api/'+path,401)
  await del('posts/not-a-uuid',token,400)
  assert.equal((await get(prefsPath)).theme_mode,'SYSTEM')
  await api('PATCH',prefsPath,400,{theme_mode:'BLUE'})
  await api('PATCH',prefsPath,400,{user_id:saved.id})
  const changeset={theme_mode:'DARK',compact_mode:true,low_data_mode:true,notify_dms:false,notify_pings:false,notify_breaks:true,compress_images:false,profile_visibility:'CONNECTIONS',ping_permission:'NOBODY'}
  await api('PATCH',prefsPath,200,changeset)
  assert.ok(!(await inbox(token)).items.some(i=>['dm','ping','accepted'].includes(i.kind)))
  const persisted=await get(prefsPath)
  for(const [k,v] of Object.entries(changeset))assert.equal(persisted[k],v)
  assert.equal((await get(prefsPath,other)).theme_mode,'SYSTEM')
  await get('users/'+firstId,observer,404)
  assert.equal((await get('users/'+firstId,other)).id,firstId)
  await post(ping,{recipient_id:firstId},observer,403)
  await api('PATCH',prefsPath,200,{ping_permission:'SAME_ROLE'})
  await post(ping,{recipient_id:firstId},observer,403)
  await api('PATCH',prefsPath,200,{ping_permission:'SAME_TRACK'})
  await post(ping,{recipient_id:firstId},observer,403)
  await api('PATCH',prefsPath,200,{ping_permission:'NETWORK'})
  const withdrawal=await post(ping,{recipient_id:firstId},observer)
  await del(ping+'s/'+withdrawal.id,token,403)
  await del(ping+'s/'+withdrawal.id,observer)
  await post(block+saved.id,{},token,200)
  assert.equal((await get('safety/blocks'))[0].id,saved.id)
  await api('DELETE',block+saved.id,200)

  const replyPath=path+'/replies/'+parent.id
  await del(replyPath,other,403)
  await del(replyPath)
  assert.equal((await get(path)).replies[0].parent_reply_id,null)
  await del(replyPath,token,404)
  await api('PATCH',path,403,{body:'No'},other)
  assert.equal((await api('PATCH',path,200,{body:'Edited'})).body,'Edited')
  await del(path,other,403)
  await del(path)
  await get(path,token,404)
  await del(path,token,404)
  const pinned=await post(board,{kind:'NOTE',content:'Remove me'})
  await del(board+'/'+pinned.id,other,403)
  await del(board+'/'+pinned.id)
  await del(board+'/'+pinned.id,token,404)
  const sent=await post(dm,{body:'Hide only here'})
  await del('messages/'+sent.id,other,403)
  await del('messages/'+sent.id)
  assert.ok(!(await get(dm)).some(m=>m.id===sent.id))
  assert.ok((await get(reverse,other)).some(m=>m.id===sent.id))
  const connection=(await get('connections')).accepted[0]
  await del(ping+'s/'+connection.id,observer,403)
  await del(ping+'s/'+connection.id)
  await get(dm,token,403)
  const hosted=await post('breaks',{topic:'Close test'})
  await post('breaks/'+hosted.id+'/join',{},other,200)
  await del('breaks/'+hosted.id,other,403)
  await del('breaks/'+hosted.id)
  await del('breaks/'+hosted.id,token,410)
  assert.ok(!(await get('breaks')).some(r=>r.id===hosted.id))

  const invites='users/me/invites'
  await post(invites,{},token,403)
  const generated=await post(invites,{},observer)
  const available=await get(invites,observer)
  assert.equal(available.vouch_quota,2)
  assert.equal(available.invites[0].invite_code,generated.invite_code)
  await del('users/me',observer,400,{password})
  await del('users/me',observer,403,{confirm:'DEACTIVATE',password:'wrongpass'})
  await del('users/me',observer,200,{confirm:'DEACTIVATE',password})
  await get('users/me',observer,401)
  await call('POST',login,401,{handle:'observer',password})
  await call('POST',register,400,{...input,invite_code:generated.invite_code})

  // Rejected input also consumes quota. Each endpoint has an independent bucket.
  process.env.APPROVED_EMAIL_DOMAINS = 'school.example'
  process.env.RESEND_API_KEY = 'mock'
  process.env.RESEND_FROM = 'test@example.org'
  const { mailer } = await import('../src/modules/auth/otp.js')
  let code
  mailer.send = async (_,value) => { code=value }
  const address = {email:'student@school.example'}
  const issue = '/api/auth/otp/send'
  const verify = '/api/auth/otp/verify'
  await call('POST',issue,400,{email:'student@school.example.evil.org'})
  await call('POST',issue,200,address)
  await call('POST',issue,429,address)
  await call('POST',verify,400,{...address,code:code==='000000'?'111111':'000000'})
  const {ticket} = await call('POST',verify,200,{...address,code})
  await call('POST',verify,400,{...address,code})
  const details = {...address,ticket,handle:'verified',display_name:'Test',role_type:'STUDENT',password}
  await call('POST',register,400,{...details,email:'other@school.example'})
  const verified = await call('POST',register,201,details)
  assert.equal(verified.user.email,address.email)
  assert.ok(verified.user.email_verified_at)
  assert.ok(!verified.user.email_key)
  await call('POST',register,400,details)
  await call('POST',login,200,{...address,password})
  const expiredAddress = {email:'expired@school.example'}
  await call('POST',issue,200,expiredAddress)
  await db.query("UPDATE signup_codes SET expires_at=now()-interval '1 second'")
  await call('POST',verify,400,{...expiredAddress,code})
  const locked = {email:'locked@school.example'}
  await call('POST',issue,200,locked)
  for (let i=0;i<5;i++) {
    await call('POST',verify,400,{...locked,code:code==='999999'?'000000':'999999'})
  }
  await call('POST',verify,400,{...locked,code})
  for (const route of ['auth/login','vouch/request','posts','connections/ping']) {
    let limited = false
    for (let i=0; i<31; i++) {
      const res = await fetch('http://127.0.0.1:'+server.address().port+'/api/'+route,{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'{}'
      })
      const payload = await res.json()
      if (res.status === 429) {
        assert.equal(payload.ok,false)
        assert.equal(payload.error.code,'RATE_LIMITED')
        assert.ok(Number(res.headers.get('retry-after'))>0)
        limited = true
        break
      }
      assert.equal(res.status,400)
    }
    assert.ok(limited,route)
  }
  await get('posts')
})
