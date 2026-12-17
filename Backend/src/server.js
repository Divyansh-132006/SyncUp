import { app } from './app.js'
import { config } from './config/index.js'

app.listen(config.PORT, () => console.log('SyncUp listening on port', config.PORT))
