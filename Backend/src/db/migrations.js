import { recovery } from './recovery.js'
import { protect } from './protect.js'
import { readFile } from 'node:fs/promises'

export async function migrate(client) {
  // Part 1 shipped without a migration ledger. Each file runs atomically.
  for (const [table,file] of [
    ['users','001_init.sql'],
    ['posts','002_social_part2.sql'],
    ['break_rooms','003_breaks_status_safety.sql'],
    ['uploaded_images','004_images.sql'],
    ['user_settings','005_actions.sql'],
    ['notifications','006_notifications.sql']
  ]) {
    const { rows } = await client.query('SELECT to_regclass($1) IS NOT NULL AS present',[table])
    if (!rows[0].present) {
      await client.query(await readFile(new URL('./migrations/' + file,import.meta.url),'utf8'))
    }
  }
  await protect(client)
  await recovery(client)
}
