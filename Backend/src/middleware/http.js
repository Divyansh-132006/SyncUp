import { randomUUID } from 'node:crypto'
import { config } from '../config/index.js'
import { ZodError } from 'zod'

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const send = (res, data, status = 200) => res.status(status).json({ ok: true, data })

export function errors(err, req, res, next) {
  if (res.headersSent) return next(err)
  let error = err
  if (err instanceof ZodError) {
    const issue = err.issues[0]
    error = new ApiError(400, 'INVALID_INPUT', 'Invalid ' + (issue.path.join('.') || 'request'))
  } else if (err.code === '23505') {
    error = new ApiError(409, 'CONFLICT', 'Email, handle or pending application already exists')
  } else if (!(err instanceof ApiError)) {
    if (err.status >= 400 && err.status < 500) {
      error = new ApiError(err.status, 'INVALID_REQUEST', 'Invalid request body or URL')
    } else {
      error = new ApiError(500, 'INTERNAL_ERROR', 'Unexpected server error')
    }
  }
  const { status, code, message } = error
  if (status >= 500) {
    console.error(JSON.stringify({ request_id:req.id, method:req.method, status, code }))
  }
  res.status(status).json({ ok: false, error: { code, message } })
}

const origins = new Set(config.CORS_ORIGINS.split(',').map(s => s.trim()).filter(Boolean))

export function requestContext(req,res,next) {
  const incoming = req.get('X-Request-ID')
  req.id = incoming && /^[a-zA-Z0-9._-]{1,80}$/.test(incoming) ? incoming : randomUUID()
  res.set('X-Request-ID',req.id)
  res.set('Cache-Control','no-store')
  res.vary('Origin')
  const origin = req.get('Origin')
  if (origin && (origins.has(origin) || origins.has('*'))) {
    res.set('Access-Control-Allow-Origin',origins.has('*') ? '*' : origin)
    res.set('Access-Control-Expose-Headers','X-Request-ID, Retry-After')
  }
  if (req.method === 'OPTIONS' && req.get('Access-Control-Request-Method')) {
    if (!res.hasHeader('Access-Control-Allow-Origin')) {
      return next(new ApiError(403,'CORS_DENIED','Origin not allowed'))
    }
    res.set('Access-Control-Allow-Methods','GET, POST, PUT, PATCH, DELETE, OPTIONS')
    res.set('Access-Control-Allow-Headers','Authorization, Content-Type, X-Request-ID')
    return res.status(204).end()
  }
  next()
}
