import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { PGlite } from '@electric-sql/pglite'
import { migrate } from '../src/db/migrations.js'
import { mailboxKey,seal,digest } from '../src/identity.js'

test('private reset, revocation, duplicate signup and alias protection', async t => {
  process.env.IDENTITY_KEY=randomBytes(32).toString('hex')
  process.env.JWT_SECRET=randomBytes(32).toString('hex')
  process.env.DATABASE_URL='postgres://localhost/unused'
  process.env.APPROVED_EMAIL_DOMAINS='gmail.com'
  process.env.RESEND_API_KEY='mock'
  process.env.RESEND_FROM='test@example.org'
  const {pool}=await import('../src/db/index.js')
  const {app}=await import('../src/app.js')
  const {mailer}=await import('../src/modules/auth/otp.js')
  const db=new PGlite()
  t.after(async()=>{ await db.close(); await pool.end() })
  await db.transaction(tx=>migrate({query:(sql,args)=>args || /^SELECT/i.test(sql) ? tx.query(sql,args) : tx.exec(sql)}))
  pool.query=db.query.bind(db)
  pool.connect=async()=>({query:pool.query,release(){}})
  const server=app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  let sent
  mailer.send=async(email,code,purpose)=>{sent={email,code,purpose}}
  async function post(path,body,status=200) {
    const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/auth/'+path,{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    const result=await response.json()
    assert.equal(response.status,status,path+' '+result.error?.code)
    return result.data
  }
  const email='new.student@gmail.com'
  const password='original-pass'
  const account={email,password,display_name:'Student',handle:'student',role_type:'STUDENT'}
  await post('otp/send',{email})
  const {ticket}=await post('otp/verify',{email,code:sent.code})
  const session=await post('register',{...account,ticket},201)
  assert.equal(session.user.session_version,undefined)
  const alias='NewStudent+test@gmail.com'
  await post('otp/send',{email:alias},429)
  await db.query("UPDATE signup_codes SET sent_at=now()-interval '2 minutes'")
  await post('otp/send',{email:alias})
  await post('otp/verify',{email:alias,code:sent.code},409)
  assert.notEqual(mailboxKey('a.b@school.example'),mailboxKey('ab@school.example'))
  const invite_code=randomBytes(24).toString('base64url')
  await db.query("INSERT INTO invite_codes(code,created_by,expires_at,sealed_code) VALUES ($1,$2,now()+interval '1 hour',$3)",
    [digest('invite',invite_code),session.user.id,seal(invite_code,'invites')])
  await post('register',{...account,email:'  NEW.STUDENT@GMAIL.COM  ',handle:'other',invite_code},409)
  await post('register',{...account,email:alias,handle:'other',invite_code},409)
  assert.equal((await db.query('SELECT used_by FROM invite_codes')).rows[0].used_by,null)
  assert.equal((await db.query('SELECT id FROM users')).rows.length,1)
  sent=null
  const unknown=await post('reset/request',{email:'missing@example.org'},202)
  assert.equal(sent,null)
  assert.deepEqual(await post('reset/request',{email:alias},202),unknown)
  assert.equal(sent.email,email)
  assert.equal(sent.purpose,'password reset')
  const next='replacement-pass'
  const change={email,password:next,code:sent.code}
  const wrong={...change,code:sent.code==='111111'?'222222':'111111'}
  for(let i=0;i<5;i++) await post('reset/confirm',wrong,400)
  await post('reset/confirm',change,400)
  await db.query("UPDATE password_resets SET sent_at=now()-interval '2 minutes'")
  await post('reset/request',{email},202)
  await db.query("UPDATE password_resets SET expires_at=now()-interval '1 minute',sent_at=now()-interval '2 minutes'")
  await post('reset/confirm',{...change,code:sent.code},400)
  await post('reset/request',{email},202)
  change.code=sent.code
  await post('reset/confirm',change)
  await post('reset/confirm',change,400)
  await post('login',{email,password},401)
  await post('refresh',{refresh_token:session.refresh_token},401)
  const {verifyToken}=await import('../src/middleware/auth.js')
  await assert.rejects(verifyToken(session.access_token,'access'))
  const updated=await post('login',{email,password:next})
  const renewed=await post('refresh',{refresh_token:updated.refresh_token})
  assert.equal((await verifyToken(renewed.access_token,'access')).sub,session.user.id)
})
