import { owner } from '../../identity.js'
import { settings } from './settings.js'
import { verifyOwner } from '../uploads/index.js'
import { Router } from 'express'
import { z } from 'zod'
import { profile } from '../schema.js'
import { pool } from '../../db/index.js'
import { authenticate } from '../../middleware/auth.js'
import { send } from '../../middleware/http.js'

export const users = Router()
const patch = z.object(profile).partial().strict().refine(obj => Object.keys(obj).length > 0)

users.get('/me', authenticate, async (req, res) => {
  const { rows } = await pool.query("SELECT to_jsonb(u)-'password_hash' AS profile FROM users u WHERE id=$1", [req.userId])
  send(res, owner(rows[0].profile))
})

users.patch('/me', authenticate, async (req, res) => {
  const changes = patch.parse(req.body)
  await verifyOwner(changes.avatar_url,req.userId)
  // Column names come exclusively from the static profile schema.
  const keys = Object.keys(profile).filter(key => Object.hasOwn(changes,key))
  const assignments = keys.map((key,i) => key + '=$' + (i+2))
  const { rows } = await pool.query(
    `UPDATE users u SET ${assignments.join(',')} WHERE id=$1 RETURNING to_jsonb(u)-'password_hash' AS profile`,
    [req.userId,...keys.map(key => changes[key])])
  send(res, owner(rows[0].profile))
})

users.use(settings)
