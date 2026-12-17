import { pool, transaction } from './index.js'
import { migrate } from './migrations.js'

try {
  await transaction(migrate)
} finally {
  await pool.end()
}
