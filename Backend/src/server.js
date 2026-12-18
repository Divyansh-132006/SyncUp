import { scheduleDelivery } from './modules/notifications.js'
import { app } from './app.js'
import { config } from './config/index.js'

import { pool } from './db/index.js'
import { digest } from './identity.js'

const { rows } = await pool.query('SELECT fingerprint FROM identity_config')
if (rows[0]?.fingerprint !== digest('config','SyncUp')) throw Error('Wrong IDENTITY_KEY')
app.locals.deliver=true
void scheduleDelivery()
app.listen(config.PORT, () => console.log('SyncUp listening on port', config.PORT))
