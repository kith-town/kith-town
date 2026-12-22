import type { Config } from 'drizzle-kit'

export default {
  schema: ['./src/db/schema.ts', './src/db/line-table.ts'],
  out: './drizzle',
  dialect: 'sqlite',
  driver: 'd1-http'
} satisfies Config
