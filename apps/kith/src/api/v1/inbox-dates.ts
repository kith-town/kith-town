import type { z } from '@hono/zod-openapi'
import { readyToDate } from '../../campaigns/ready-to-date.ts'
import type { Env } from '../../env.ts'
import type { PersonId } from '../../people.ts'
import type { InboxItem } from './inbox-schemas.ts'

/** Campaigns of theirs whose players have joined and have no date yet. */
export async function datesToFind(
  env: Env,
  userId: PersonId
): Promise<z.infer<typeof InboxItem>[]> {
  return (await readyToDate(env, userId)).map(({ id, name, circleId, at, players }) => ({
    kind: 'find-date' as const,
    id: `find-date:${id}`,
    at,
    circleId,
    table: { id, name },
    players
  }))
}
