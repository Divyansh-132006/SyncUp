import { z } from 'zod'

export const field = max => z.string().trim().min(1).max(max).regex(/^[^\x00]+$/)
export const email = field(254).email().toLowerCase()
export const handle = field(30).regex(/^[a-zA-Z0-9_]{3,30}$/).toLowerCase()
export const role = z.enum(['STUDENT','EMPLOYEE'])
export const password = z.string().min(8).max(72).refine(s => Buffer.byteLength(s) <= 72)
export const imageUrl = z.string().startsWith('/api/uploads/image/').length(55)
export const profile = {
  avatar_url: imageUrl.nullable(),
  display_name: field(80),
  role_type: role,
  role_badge: field(80).nullable(),
  track: field(80).nullable(),
  bio: z.string().trim().max(160).regex(/^[^\x00]*$/).nullable()
}
