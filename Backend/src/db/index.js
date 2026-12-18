import pg from 'pg'
import { config } from '../config/index.js'

const connection = new URL(config.DATABASE_URL)
if (connection.hostname.endsWith('.neon.tech')) connection.searchParams.set('sslmode','verify-full')
export const pool = new pg.Pool({
  connectionString: connection.toString(),
  connectionTimeoutMillis: 15000
})
pool.on('error', err => console.error('Idle connection failure', err.code))

export async function transaction(work) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  } finally {
    client.release()
  }
}
