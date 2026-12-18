import { reset } from './modules/auth/reset.js'
import { notifications, scheduleDelivery } from './modules/notifications.js'
import { uploads } from './modules/uploads/index.js'
import { stream } from './events.js'
import { breaks } from './modules/breaks/index.js'
import { status } from './modules/status/index.js'
import { safety } from './modules/safety/index.js'
import { rateLimit } from './middleware/rateLimit.js'
import { authenticate } from './middleware/auth.js'
import { posts } from './modules/posts/index.js'
import { circles } from './modules/circles/index.js'
import { connections } from './modules/connections/index.js'
import { messages } from './modules/messages/index.js'
import express from 'express'
import { pool } from './db/index.js'
import { auth } from './modules/auth/index.js'
import { otp } from './modules/auth/otp.js'
import { users } from './modules/users/index.js'
import { vouch } from './modules/vouch/index.js'
import { ApiError, errors, send, requestContext } from './middleware/http.js'

export const app = express()
app.disable('x-powered-by')
app.use(requestContext)
app.use('/api/uploads', authenticate, uploads)
app.use(express.json({ limit: '16kb' }))
app.get(['/health','/ready'], async (req, res) => {
  let timeout
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_,reject) => { timeout = setTimeout(reject,5000) })
    ])
  } catch {
    throw new ApiError(503, 'DB_UNAVAILABLE', 'Database unavailable')
  } finally {
    clearTimeout(timeout)
  }
  send(res, { db: 'ok', uptime: process.uptime() })
})
app.use('/api', (req,res,next) => {
  if (req.app.locals.deliver && ['POST','PATCH'].includes(req.method) && !req.path.startsWith('/notifications')) {
    res.once('finish',()=>{ if (res.statusCode<300) void scheduleDelivery() })
  }
  next()
})
app.use('/api/notifications',authenticate,notifications)
app.get('/api/events', authenticate, stream)
app.use('/api/auth', (req,res,next) => { res.set('Cache-Control','no-store'); next() })
app.use('/api/auth/reset', rateLimit(15), reset)
app.use('/api/auth/otp', rateLimit(15), otp)
app.use('/api/auth', rateLimit(20), auth)
app.post('/api/vouch/request', rateLimit(10))
app.use('/api/breaks', authenticate, breaks)
app.use('/api/status', authenticate, status)
app.use('/api/safety', authenticate, safety)
app.use('/api/users', users)
app.use('/api/vouch', vouch)
app.use('/api/posts', authenticate, posts)
app.use('/api/circles', authenticate, circles)
app.use('/api/connections', authenticate, connections)
app.use('/api/messages', authenticate, messages)
app.use((req, res, next) => next(new ApiError(404, 'NOT_FOUND', 'Route not found')))
app.use(errors)
