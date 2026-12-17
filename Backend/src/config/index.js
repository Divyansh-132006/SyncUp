import 'dotenv/config'
import { z } from 'zod'

export const config = z.object({
  DATABASE_URL: z.string().url().regex(/^postgres(ql)?:/),
  JWT_SECRET: z.string().trim().min(32),
  CORS_ORIGINS: z.string().default('http://localhost:8081,http://localhost:3000'),
  PORT: z.coerce.number().int().positive().max(65535).default(3000)
}).parse(process.env)
