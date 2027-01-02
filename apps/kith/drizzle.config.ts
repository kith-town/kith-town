import type { Config } from 'drizzle-kit'

export default {
  schema: [
    './src/db/schema.ts',
    './src/db/circle-table.ts',
    './src/db/retired-tables.ts',
    './src/db/line-table.ts',
    './src/db/conduct-tables.ts',
    './src/db/availability-table.ts',
    './src/db/block-table.ts',
    './src/db/news-table.ts',
    './src/db/push-table.ts',
    './src/db/again-tables.ts',
    './src/db/wiki-tables.ts'
  ],
  out: './drizzle',
  dialect: 'sqlite',
  driver: 'd1-http'
} satisfies Config
