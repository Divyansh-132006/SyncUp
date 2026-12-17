import { Router } from 'express'
import { z } from 'zod'
import { pool, transaction } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field } from '../schema.js'
import { member, one } from '../social.js'

export const circles = Router()
const slug = field(80).toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
const create = z.object({ slug, name: field(100), description: field(500).optional() }).strict()
const item = z.object({ kind: z.enum(['NOTE','LINK','QUESTION']), content: field(280) }).strict()
const join = 'INSERT INTO circle_members(circle_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING'

circles.get('/', async (req,res) => {
  const { q } = z.object({ q: field(100).optional() }).strict().parse(req.query)
  const { rows } = await pool.query(
    `SELECT c.*, m.user_id IS NOT NULL AS joined FROM circles c
     LEFT JOIN circle_members m ON m.circle_id=c.id AND m.user_id=$1
     WHERE strpos(lower(c.name || ' ' || c.slug || ' ' || c.description),lower($2))>0
     ORDER BY c.name,c.id`, [req.userId,q ?? ''])
  send(res,rows)
})

circles.post('/', async (req,res) => {
  const data = create.parse(req.body)
  const result = await transaction(async db => {
    const circle = await db.query(
      `INSERT INTO circles(slug,name,description,created_by) VALUES ($1,$2,$3,$4)
       ON CONFLICT DO NOTHING RETURNING *`, [data.slug,data.name,data.description ?? '',req.userId])
    if (!circle.rows.length) throw new ApiError(409,'SLUG_TAKEN','Circle already exists')
    await db.query(join,[circle.rows[0].id,req.userId])
    return circle.rows[0]
  })
  send(res,result,201)
})

circles.param('slug', async (req,res,next,value) => {
  const circle = await one('SELECT id FROM circles WHERE slug=$1',[slug.parse(value)])
  req.circleId = circle.id
  next()
})

for (const action of ['join','leave']) {
  circles.post('/:slug/' + action, async (req,res) => {
    const joined = action === 'join'
    await pool.query(joined ? join : 'DELETE FROM circle_members WHERE circle_id=$1 AND user_id=$2',
      [req.circleId,req.userId])
    send(res,{ joined })
  })
}

circles.get('/:slug/board', async (req,res) => {
  await member(req.circleId,req.userId)
  const { rows } = await pool.query(
    'SELECT * FROM circle_board_items WHERE circle_id=$1 AND expires_at>now() ORDER BY created_at DESC,id',
    [req.circleId])
  send(res,rows)
})

circles.post('/:slug/board', async (req,res) => {
  const { kind,content } = item.parse(req.body)
  const result = await transaction(async db => {
    await member(req.circleId,req.userId,db)
    return one('INSERT INTO circle_board_items(circle_id,author_id,kind,content) VALUES ($1,$2,$3,$4) RETURNING *',
      [req.circleId,req.userId,kind,content],db)
  })
  send(res,result,201)
})

circles.delete('/:slug/board/:itemId',async(req,res)=>{
  const ids=[req.circleId,z.string().uuid().parse(req.params.itemId)]
  const item=await one('SELECT author_id FROM circle_board_items WHERE circle_id=$1 AND id=$2',ids)
  if(item.author_id!==req.userId) throw new ApiError(403,'AUTHOR_ONLY','Only the author can remove this item')
  await one('DELETE FROM circle_board_items WHERE circle_id=$1 AND id=$2 AND author_id=$3 RETURNING id',[...ids,req.userId])
  send(res,{deleted:true})
})
