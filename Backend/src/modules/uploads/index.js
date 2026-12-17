import express from 'express'
import sharp from 'sharp'
import { z } from 'zod'
import { pool } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { rateLimit } from '../../middleware/rateLimit.js'
import { uuid } from '../social.js'

export const uploads = express.Router()
const maxBytes = 5 * 1024 * 1024
const body = z.object({
  mime_type: z.enum(['image/jpeg','image/png','image/webp']),
  base64: z.string().min(4)
}).strict()

export async function verifyOwner(url, owner, db = pool) {
  if (!url) return
  const { rows } = await db.query(
    'SELECT 1 FROM uploaded_images WHERE url=$1 AND owner_id=$2',[url,owner])
  if (!rows.length) throw new ApiError(400,'INVALID_IMAGE','Choose an image you uploaded')
}

uploads.post('/image',rateLimit(15),express.json({limit:'7mb'}),async (req,res) => {
  const input = body.parse(req.body)
  const tooLarge = new ApiError(413,'IMAGE_TOO_LARGE','Image must be at most 5 MiB')
  const invalid = new ApiError(400,'INVALID_IMAGE','Choose a valid JPEG, PNG or WebP still image')
  if (input.base64.length > 4*Math.ceil(maxBytes/3)) throw tooLarge
  const bytes = Buffer.from(input.base64,'base64')
  if (bytes.length > maxBytes) throw tooLarge
  if (bytes.toString('base64') !== input.base64) throw invalid
  let content
  try {
    const image = sharp(bytes,{ limitInputPixels: 25000000, failOn:'warning' })
    const info = await image.metadata()
    if ('image/'+info.format !== input.mime_type || (info.pages ?? 1) !== 1) throw invalid
    // Decode completely and strip metadata, including GPS coordinates.
    content = await image.rotate().resize(2048,2048,{fit:'inside',withoutEnlargement:true})
      .flatten({background:'#FFFFFF'}).jpeg({quality:88}).toBuffer()
  } catch {
    throw invalid
  }
  if (content.length > maxBytes) throw tooLarge
  const { rows } = await pool.query(
    'INSERT INTO uploaded_images(owner_id,content) VALUES ($1,$2) RETURNING url',
    [req.userId,content])
  send(res,rows[0],201)
})

uploads.get('/image/:id',async (req,res) => {
  const url = '/api/uploads/image/'+uuid.parse(req.params.id)
  const { rows } = await pool.query(
    `SELECT i.content FROM uploaded_images i WHERE i.url=$1
     AND NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=$2 AND peer_id=i.owner_id)
     AND (i.owner_id=$2 OR EXISTS (SELECT FROM users WHERE avatar_url=i.url)
       OR EXISTS (SELECT FROM posts p WHERE p.image_url=i.url AND
         (p.circle_id IS NULL OR EXISTS (SELECT FROM circle_members m
            WHERE m.circle_id=p.circle_id AND m.user_id=$2))))`,[url,req.userId])
  if (!rows.length) throw new ApiError(404,'NOT_FOUND','Image unavailable')
  const image = Buffer.from(rows[0].content)
  res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'})
  // JSON lets the Expo client reuse its authenticated refresh/retry path on every platform.
  if (req.query.format === 'json') return send(res,{uri:'data:image/jpeg;base64,'+image.toString('base64')})
  res.type('image/jpeg').send(image)
})