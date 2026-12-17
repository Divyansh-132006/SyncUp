import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { pool, transaction } from './index.js'
import { email } from '../modules/schema.js'

try {
  const address = email.parse(process.argv[2])
  const password = randomBytes(24).toString('base64url')
  const hash = await bcrypt.hash(password, 12)
  await transaction(async client => {
    await client.query('LOCK TABLE users IN EXCLUSIVE MODE')
    const result = await client.query(
      "INSERT INTO users(email,password_hash,handle,display_name,role_type) SELECT $1,$2,'founder','Founder','EMPLOYEE' WHERE NOT EXISTS (SELECT FROM users)",
      [address, hash])
    if (!result.rowCount) throw new Error('Bootstrap requires an empty users table')
  })
  console.log('Founder password (save securely):', password)
} finally {
  await pool.end()
}
