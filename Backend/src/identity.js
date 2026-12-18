import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import 'dotenv/config'

function derive(label) {
  const key = process.env.IDENTITY_KEY
  if (!/^[0-9a-f]{64}$/i.test(key ?? '')) throw Error('Set IDENTITY_KEY to 32 random bytes encoded as hex')
  return createHmac('sha256', Buffer.from(key,'hex')).update(label).digest()
}

export function digest(label, value) {
  return createHmac('sha256',derive(label)).update(value).digest('hex')
}

export function seal(address, scope = 'users') {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm',derive(scope + ':email'),iv)
  const bytes = Buffer.concat([iv,cipher.update(address,'utf8'),cipher.final(),cipher.getAuthTag()])
  return 'v1:' + bytes.toString('hex')
}

export function reveal(value, scope = 'users') {
  if (!value.startsWith('v1:')) throw Error('Run database migration before using encrypted email')
  const bytes = Buffer.from(value.slice(3),'hex')
  const cipher = createDecipheriv('aes-256-gcm',derive(scope + ':email'),bytes.subarray(0,12))
  cipher.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString()
}

export function mailboxKey(address) {
  const normalized = address.trim().toLowerCase()
  const [name,domain] = normalized.split('@')
  const gmail = domain === 'gmail.com' || domain === 'googlemail.com'
  return digest('users',gmail ? name.split('+')[0].replaceAll('.','')+'@gmail.com' : normalized)
}

export function owner({ password_hash, email_key, session_version, email, ...user }) {
  return { ...user, email: reveal(email) }
}
