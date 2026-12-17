import { randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { config } from '../config/index.js'
import { pool } from '../db/index.js'
import { ApiError } from './http.js'

function sign(id,type,expiresIn) {
  return jwt.sign({ type },config.JWT_SECRET,{
    subject:id, algorithm:'HS256', expiresIn, jwtid:randomUUID()
  })
}

export function accessToken(id) {
  return sign(id,'access','15m')
}

export function session(row) {
  const { password_hash, ...user } = row
  return { user, access_token: accessToken(user.id), refresh_token: sign(user.id,'refresh','7d') }
}

export async function verifyToken(token,type) {
  const unauthorized = new ApiError(401,'UNAUTHORIZED','Valid '+type+' token required')
  let claims
  try {
    claims = jwt.verify(token,config.JWT_SECRET,{ algorithms:['HS256'] })
  } catch {
    throw unauthorized
  }
  if (claims.type !== type || !Number.isSafeInteger(claims.exp) ||
      !z.string().uuid().safeParse(claims.sub).success) throw unauthorized
  const { rows } = await pool.query('SELECT id FROM users WHERE id=$1 AND deactivated_at IS NULL',[claims.sub])
  if (!rows.length) throw unauthorized
  return claims
}

export async function authenticate(req,res,next) {
  const token = /^Bearer (\S+)$/i.exec(req.get('authorization'))?.[1]
  const claims = await verifyToken(token,'access')
  req.userId = claims.sub
  req.tokenExpiresAt = claims.exp * 1000
  next()
}
