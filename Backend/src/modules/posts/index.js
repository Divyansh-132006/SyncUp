import { verifyOwner } from '../uploads/index.js'
import { rateLimit } from '../../middleware/rateLimit.js'
import { Router } from 'express'
import { z } from 'zod'
import { pool, transaction } from '../../db/index.js'
import { ApiError, send } from '../../middleware/http.js'
import { field, imageUrl } from '../schema.js'
import { member, one, uuid } from '../social.js'

export const posts = Router()
const create = z.object({
  image_url: imageUrl.nullish(),
  body: field(400).optional(),
  circle_id: uuid.optional(),
  repost_of_id: uuid.optional(),
  tag: field(60).optional(),
  poll_question: field(400).optional(),
  poll_options: z.array(field(120)).min(2).max(4).optional(),
  duration_hours: z.number().int().min(1).max(8760).optional()
}).strict().refine(p => {
  if (!p.poll_options) return !p.poll_question && !p.duration_hours && !!(p.body || p.repost_of_id || p.image_url)
  return !!(p.poll_question || p.body) && new Set(p.poll_options.map(s => s.toLowerCase())).size === p.poll_options.length
})
const page = z.object({
  tab: z.enum(['for_you','my_circles','cross_role']).default('for_you'),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0)
}).strict()
const reply = z.object({ body: field(400), parent_reply_id: uuid.optional() }).strict()
const vote = z.object({ option_id: uuid }).strict()

// All reads and interactions share the same visibility predicate.
const visible = `NOT EXISTS (SELECT FROM blocked_pairs WHERE viewer_id=$1 AND peer_id=p.author_id)
  AND (p.circle_id IS NULL OR EXISTS (
  SELECT FROM circle_members m WHERE m.circle_id=p.circle_id AND m.user_id=$1))`
const summary = `SELECT p.*,u.avatar_url,u.handle,u.display_name,u.role_type,
  (SELECT count(*)::int FROM post_upvotes WHERE post_id=p.id) AS upvote_count,
  EXISTS(SELECT FROM post_upvotes WHERE post_id=p.id AND user_id=$1) AS upvoted,
  (SELECT count(*)::int FROM post_replies WHERE post_id=p.id) AS reply_count,
  (SELECT option_id FROM poll_votes WHERE post_id=p.id AND voter_id=$1) AS my_vote,
  COALESCE((SELECT json_agg(json_build_object(
    'id',o.id,'label',o.label,'position',o.position,
    'vote_count',(SELECT count(*) FROM poll_votes v WHERE v.option_id=o.id)
  ) ORDER BY o.position) FROM poll_options o WHERE o.post_id=p.id),'[]') AS poll_options
  FROM posts p JOIN users u ON u.id=p.author_id WHERE ${visible}`

function details(ids,db = pool) {
  return one(summary + ' AND p.id=$2',ids,db)
}

function locked(req,work) {
  const ids = [req.userId,uuid.parse(req.params.id)]
  return transaction(async db => {
    const post = await one(`SELECT p.* FROM posts p WHERE ${visible} AND p.id=$2 FOR UPDATE`,ids,db)
    return work(db,ids,post)
  })
}

posts.post('/', rateLimit(30), async (req,res) => {
  const p = create.parse(req.body)
  const result = await transaction(async db => {
    await verifyOwner(p.image_url,req.userId,db)
    if (p.circle_id) await member(p.circle_id,req.userId,db)
    if (p.repost_of_id) {
      const source = await one(`SELECT p.circle_id FROM posts p WHERE ${visible} AND p.id=$2`,
        [req.userId,p.repost_of_id],db)
      if (source.circle_id && source.circle_id !== p.circle_id) {
        throw new ApiError(403,'PRIVATE_POST','Repost within the original circle')
      }
    }
    const post = await one(
      `INSERT INTO posts(author_id,circle_id,body,tag,poll_question,poll_closes_at,repost_of_id,image_url)
       VALUES ($1,$2,$3,$4,$5,now()+$6::int*interval '1 hour',$7,$8) RETURNING id`,
      [req.userId,p.circle_id ?? null,p.body ?? '',p.tag ?? null,
        p.poll_options ? p.poll_question ?? p.body : null,
        p.poll_options ? p.duration_hours ?? 24 : null,p.repost_of_id ?? null,p.image_url ?? null],db)
    for (const [i,label] of (p.poll_options ?? []).entries()) {
      await db.query('INSERT INTO poll_options(post_id,label,position) VALUES ($1,$2,$3)',[post.id,label,i+1])
    }
    return details([req.userId,post.id],db)
  })
  send(res,result,201)
})

posts.get('/', async (req,res) => {
  const { tab,limit,offset } = page.parse(req.query)
  const { rows } = await pool.query(summary + `
    AND ($2 <> 'my_circles' OR p.circle_id IS NOT NULL)
    ORDER BY ($2='cross_role' AND u.role_type<>(SELECT role_type FROM users WHERE id=$1)) DESC,
      p.created_at DESC,p.id LIMIT $3 OFFSET $4`,[req.userId,tab,limit,offset])
  send(res,rows)
})

posts.get('/:id', async (req,res) => {
  const post = await details([req.userId,uuid.parse(req.params.id)])
  const { rows } = await pool.query('SELECT * FROM post_replies WHERE post_id=$1 ORDER BY created_at,id',[post.id])
  send(res,{ ...post,replies: rows })
})

posts.post('/:id/upvote', async (req,res) => {
  const result = await locked(req,async (db,ids) => {
    const { rows } = await db.query('DELETE FROM post_upvotes WHERE user_id=$1 AND post_id=$2 RETURNING user_id',ids)
    if (!rows.length) await db.query('INSERT INTO post_upvotes(user_id,post_id) VALUES ($1,$2)',ids)
    const counts = await one('SELECT count(*)::int AS upvote_count FROM post_upvotes WHERE post_id=$1',[ids[1]],db)
    return { upvoted: !rows.length, ...counts }
  })
  send(res,result)
})

posts.post('/:id/vote', async (req,res) => {
  const { option_id } = vote.parse(req.body)
  const result = await locked(req,async (db,ids,post) => {
    if (!post.poll_question) throw new ApiError(400,'NOT_POLL','Post has no poll')
    const option = await db.query('SELECT id FROM poll_options WHERE post_id=$1 AND id=$2',[post.id,option_id])
    if (!option.rows.length) throw new ApiError(400,'INVALID_OPTION','Choose an option from this poll')
    const { rows } = await db.query(
      `INSERT INTO poll_votes(voter_id,post_id,option_id)
       SELECT $1,id,$3 FROM posts WHERE id=$2 AND poll_closes_at>clock_timestamp()
       ON CONFLICT(post_id,voter_id) DO UPDATE SET option_id=excluded.option_id RETURNING option_id`,
      [...ids,option_id])
    if (!rows.length) throw new ApiError(409,'POLL_CLOSED','Poll closed')
    return details(ids,db)
  })
  send(res,result)
})

posts.post('/:id/replies', async (req,res) => {
  const data = reply.parse(req.body)
  const result = await locked(req,async (db,ids) => {
    if (data.parent_reply_id) {
      await one('SELECT id FROM post_replies WHERE post_id=$1 AND id=$2',[ids[1],data.parent_reply_id],db)
    }
    return one('INSERT INTO post_replies(author_id,post_id,body,parent_reply_id) VALUES ($1,$2,$3,$4) RETURNING *',
      [...ids,data.body,data.parent_reply_id ?? null],db)
  })
  send(res,result,201)
})

function checkAuthor(row,req) {
  if (row.author_id!==req.userId) throw new ApiError(403,'AUTHOR_ONLY','Only the author can do this')
}

posts.patch('/:id',async(req,res)=>{
  const {body} = z.object({body:field(400)}).strict().parse(req.body)
  const result = await locked(req,async(db,ids,post)=>{
    checkAuthor(post,req)
    await db.query('UPDATE posts SET body=$1 WHERE id=$2',[body,post.id])
    return details(ids,db)
  })
  send(res,result)
})

posts.delete('/:id',async(req,res)=>{
  const id = uuid.parse(req.params.id)
  await transaction(async db=>{
    checkAuthor(await one('SELECT author_id FROM posts WHERE id=$1 FOR UPDATE',[id],db),req)
    await db.query('DELETE FROM posts WHERE id=$1 AND author_id=$2',[id,req.userId])
  })
  send(res,{deleted:true})
})

posts.delete('/:id/replies/:replyId',async(req,res)=>{
  const ids=[uuid.parse(req.params.id),uuid.parse(req.params.replyId)]
  await transaction(async db=>{
    await one('SELECT id FROM posts WHERE id=$1 FOR UPDATE',[ids[0]],db)
    const row=await one('SELECT author_id,parent_reply_id FROM post_replies WHERE post_id=$1 AND id=$2 FOR UPDATE',ids,db)
    checkAuthor(row,req)
    // Preserve responses by other authors instead of cascading through the branch.
    await db.query('UPDATE post_replies SET parent_reply_id=$3 WHERE post_id=$1 AND parent_reply_id=$2',[...ids,row.parent_reply_id])
    await db.query('DELETE FROM post_replies WHERE post_id=$1 AND id=$2 AND author_id=$3',[...ids,req.userId])
  })
  send(res,{deleted:true})
})
