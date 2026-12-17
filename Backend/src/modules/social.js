import { z } from 'zod'
import { pool } from '../db/index.js'
import { ApiError } from '../middleware/http.js'

export const uuid = z.string().uuid().transform(value => value.toLowerCase())

export async function one(sql, params, db = pool) {
  const { rows } = await db.query(sql, params)
  if (!rows.length) throw new ApiError(404, 'NOT_FOUND', 'Resource not found')
  return rows[0]
}

export async function member(circleId, userId, db = pool) {
  const { rows } = await db.query(
    'SELECT 1 FROM circle_members WHERE circle_id=$1 AND user_id=$2 FOR SHARE', [circleId,userId])
  if (!rows.length) throw new ApiError(403, 'MEMBERS_ONLY', 'Join the circle first')
}

export function peer(value, userId) {
  const id = uuid.parse(value)
  if (id === userId) throw new ApiError(400, 'SELF', 'Choose another member')
  return id
}
