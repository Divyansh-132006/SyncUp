import { ApiError } from './http.js'

// One fixed minute window per endpoint group, local to this process.
export function rateLimit(max) {
  const clients = new Map()
  const windowMs = 60000
  setInterval(() => {
    const now = Date.now()
    for (const [key,entry] of clients) {
      if (entry.until <= now) clients.delete(key)
    }
  },windowMs).unref()

  return (req,res,next) => {
    const key = req.userId ?? req.ip
    const now = Date.now()
    let entry = clients.get(key)
    if (!entry || entry.until <= now) {
      entry = { count: 0, until: now + windowMs }
      clients.set(key,entry)
    }
    if (++entry.count > max) {
      res.set('Retry-After',String(Math.ceil((entry.until-now)/1000)))
      return next(new ApiError(429,'RATE_LIMITED','Too many requests. Try again shortly.'))
    }
    next()
  }
}
