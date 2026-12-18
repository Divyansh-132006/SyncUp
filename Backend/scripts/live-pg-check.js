import { seal, digest } from '../src/identity.js'
import 'dotenv/config'
import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import bcrypt from 'bcryptjs'

// Run explicitly against a migrated test database, outside node --test discovery.
if (!process.env.DATABASE_URL?.trim()) {
  console.log('SKIP live PostgreSQL check: DATABASE_URL is unset')
} else {
  process.env.JWT_SECRET = randomBytes(48).toString('hex')
  process.env.PORT = '3000'
  try {
    await run()
  } catch (error) {
    console.error('FAIL', error.code ?? '', error.message)
    process.exitCode = 1
  }
}

async function run() {
  const { pool,transaction } = await import('../src/db/index.js')
  const { app } = await import('../src/app.js')
  const { session } = await import('../src/middleware/auth.js')
  const tag = 'pg' + randomBytes(10).toString('hex')
  const email = suffix => tag + suffix + '@example.org'
  const host = randomUUID()
  const guest = randomUUID()
  const password = randomBytes(24).toString('hex')
  const applicants = [email('a'),email('b')]
  let server
  let seeded = false
  let base

  async function request(method,path,token,body) {
    const headers = { 'Content-Type':'application/json' }
    if (token) headers.Authorization = 'Bearer ' + token
    const response = await fetch(base + path,{
      method,headers,body:JSON.stringify(body),signal:AbortSignal.timeout(30000)
    })
    const json = await response.json()
    assert.equal(json.ok,response.ok,path)
    if (response.ok) assert.ok('data' in json,path)
    else assert.ok(json.error?.code && json.error.message,path)
    return { ...json,status:response.status,retry:response.headers.get('retry-after') }
  }

  async function api(method,path,token,body,expected = 200) {
    const result = await request(method,path,token,body)
    assert.equal(result.status,expected,method+' '+path+' got '+result.status+' '+(result.error?.code ?? ''))
    return result.data
  }

  // Hold a third connection until both requests are actually queued behind it.
  // PostgreSQL may queue the second waiter behind the first (tuple lock).
  async function race(name,sql,key,start,expected,code) {
    const gate = await pool.connect()
    let pending
    let waiting = 0
    try {
      await gate.query('BEGIN')
      assert.equal((await gate.query(sql,[key])).rowCount,1)
      pending = Promise.allSettled([start(0),start(1)])
      const deadline = Date.now()+15000
      do {
        const { rows } = await gate.query(`
          WITH RECURSIVE queue(pid) AS (
            SELECT pg_backend_pid()
            UNION
            SELECT l.pid FROM pg_locks l JOIN queue q ON q.pid=ANY(pg_blocking_pids(l.pid))
            WHERE NOT l.granted
          ) SELECT count(*)::int-1 AS waiting FROM queue`)
        waiting = rows[0].waiting
        if (waiting >= 2) break
        await delay(40)
      } while (Date.now()<deadline)
    } finally {
      try { await gate.query('ROLLBACK') } finally { gate.release() }
      await pending
    }
    const results = (await pending).map(r => {
      if (r.status==='rejected') throw r.reason
      return r.value
    })
    assert.deepEqual(results.map(r => r.status).sort(),expected,name+' HTTP results')
    assert.equal(results.find(r => !r.ok).error.code,code)
    assert.ok(waiting>=2,name+' did not demonstrate simultaneous database lock waits')
    console.log('PASS',name,waiting,'lock waiters, HTTP',expected.join('/'),code)
    return results.find(r => r.ok).data
  }

  try {
    const tables = ('users invite_codes vouch_requests posts poll_options poll_votes post_upvotes post_replies '+
      'circles circle_members circle_board_items connection_pings direct_messages break_rooms '+
      'break_room_participants live_statuses user_blocks user_reports blocked_pairs').split(' ')
    const missing = await pool.query('SELECT name FROM unnest($1::text[]) AS t(name) WHERE to_regclass(name) IS NULL',[tables])
    assert.equal(missing.rowCount,0,'Missing relations: '+missing.rows.map(r => r.name).join(', '))
    console.log('PASS pool and schema,',tables.length,'relations')
    const hash = await bcrypt.hash(password,10)
    await pool.query(`INSERT INTO users(id,email,handle,password_hash,display_name,role_type,vouch_quota,email_key)
      VALUES ($1,$2,$3,$4,'PG host','EMPLOYEE',1,$8),($5,$6,$7,$4,'PG guest','STUDENT',3,$9)`,
      [host,seal(email('h')),tag+'h',hash,guest,seal(email('g')),tag+'g',digest('users',email('h')),digest('users',email('g'))])
    seeded = true
    const a = session({id:host}).access_token
    const b = session({id:guest}).access_token
    server = app.listen(0,'127.0.0.1')
    await once(server,'listening')
    base = 'http://127.0.0.1:'+server.address().port+'/api'
    const ids = []
    for (const address of applicants) {
      const row = await api('POST','/vouch/request',null,{
        applicant_name:'PG check',applicant_email:address,profile_link:'https://example.org/profile',
        role_type:'STUDENT',track:'Engineering'
      },201)
      ids.push(row.id)
    }
    const approval = await race('quota','SELECT id FROM users WHERE id=$1 FOR UPDATE',host,
      i => request('POST','/vouch/requests/'+ids[i]+'/approve',a,{}),[200,403],'NO_QUOTA')
    const quota = await pool.query(`SELECT vouch_quota,
      (SELECT count(*)::int FROM invite_codes WHERE created_by=$1) AS invites,
      (SELECT count(*)::int FROM vouch_requests WHERE reviewed_by=$1 AND status='APPROVED') AS approved,
      (SELECT count(*)::int FROM vouch_requests WHERE id=ANY($2::uuid[]) AND status='PENDING') AS pending
      FROM users WHERE id=$1`,[host,ids])
    assert.deepEqual(quota.rows[0],{vouch_quota:0,invites:1,approved:1,pending:1})
    const registered = await race('redemption','SELECT code FROM invite_codes WHERE code=$1 FOR UPDATE',approval.invite_code,
      i => request('POST','/auth/register',null,{
        invite_code:approval.invite_code,role_type:'STUDENT',handle:tag+i,email:applicants[i],password,display_name:'PG check'
      }),[201,400],'INVALID_INVITE')
    const redeemed = await pool.query(`SELECT used_by,used_at IS NOT NULL AS used,
      (SELECT count(*)::int FROM users WHERE vouched_by=$1) AS accounts
      FROM invite_codes WHERE created_by=$1`,[host])
    assert.deepEqual(redeemed.rows,[{used_by:registered.user.id,used:true,accounts:1}])

    const room = await api('POST','/breaks',a,{topic:'PG check',max_participants:2},201)
    const joined = await race('last seat','SELECT id FROM break_rooms WHERE id=$1 FOR UPDATE',room.id,
      i => request('POST','/breaks/'+room.id+'/join',[b,registered.access_token][i],{}),[200,409],'ROOM_FULL')
    const seats = await pool.query('SELECT user_id FROM break_room_participants WHERE room_id=$1 AND left_at IS NULL',[room.id])
    assert.deepEqual(seats.rows.map(r => r.user_id).sort(),[host,joined.user_id].sort())

    const post = await api('POST','/posts',b,{body:'PG check'},201)
    await api('PUT','/status/me',b,{mode:'OPEN',label:'PG check'})
    const ping = await api('POST','/connections/ping',a,{recipient_id:guest},201)
    await api('POST','/messages/'+host,b,{body:'PG check'},201)
    async function visibility(visible) {
      assert.equal((await api('GET','/posts?limit=100',a)).some(p => p.id===post.id),visible)
      assert.equal((await api('GET','/status',a)).some(s => s.user_id===guest),visible)
      assert.equal((await api('GET','/connections',b)).incoming.some(p => p.id===ping.id),visible)
      const messages = await api('GET','/messages/'+guest,a,undefined,visible ? 200 : 403)
      if (visible) assert.equal(messages[0].body,'PG check')
    }
    await visibility(true)
    await api('POST','/safety/block/'+guest,a,{})
    await visibility(false)
    for (const [token,target] of [[a,guest],[b,host]]) {
      await api('POST','/connections/ping',token,{recipient_id:target},403)
      await api('POST','/messages/'+target,token,{body:'Denied'},403)
    }
    await api('DELETE','/safety/block/'+guest,a)
    await visibility(true)
    await api('PATCH','/connections/pings/'+ping.id,b,{status:'ACCEPTED'})
    await api('POST','/messages/'+guest,a,{body:'Restored'},201)
    console.log('PASS block/unblock posts, status, pings and DMs')

    for (let i=0;i<11;i++) {
      const result = await request('POST','/vouch/request',null,{})
      if (result.status===429) {
        assert.equal(result.error.code,'RATE_LIMITED')
        assert.match(result.retry,/^([1-9]|[1-5][0-9]|60)$/)
        console.log('PASS HTTP 429 RATE_LIMITED Retry-After',result.retry)
        return
      }
      assert.equal(result.status,400)
    }
    assert.fail('Expected HTTP 429 after vouch request quota')
  } finally {
    try {
      if (server?.listening) await new Promise(resolve => server.close(resolve))
      if (seeded) {
        await transaction(async db => {
          await db.query('DELETE FROM vouch_requests WHERE email_key=ANY($1::text[])',[applicants.map(x=>digest('vouch_requests',x))])
          await db.query('DELETE FROM invite_codes WHERE created_by=$1',[host])
          await db.query('DELETE FROM users WHERE id IN ($1,$2) OR (vouched_by=$1 AND email_key=ANY($3::text[]))',
            [host,guest,applicants.map(x=>digest('users',x))])
        })
        console.log('PASS fixture cleanup')
      }
    } finally {
      await pool.end()
    }
  }
}
