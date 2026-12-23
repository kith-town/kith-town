import { inArray } from 'drizzle-orm'
import { circleOf } from '../../circles/index.ts'
import { chunks } from '../../db/chunks.ts'
import { db, schema } from '../../db/index.ts'
import type { Env } from '../../env.ts'
import type { GameKind } from '../../hub/safety.ts'

/** Which circle and table a stop sign or suggestion belongs to, by its game. */
export async function gamesOf(env: Env, refs: { gameKind: GameKind; gameId: string }[]) {
  const d = db(env)
  const out = new Map<
    string,
    {
      circleId: string
      campaignId: string | null
      name: string
      channelId: string | null
      staging: boolean
    }
  >()
  const campaignIds = [...new Set(refs.filter(r => r.gameKind === 'campaign').map(r => r.gameId))]
  const gameIds = [...new Set(refs.filter(r => r.gameKind === 'board').map(r => r.gameId))]
  for (const some of chunks(campaignIds)) {
    for (const row of await d
      .select({
        id: schema.campaigns.id,
        name: schema.campaigns.name,
        circleId: schema.campaigns.circleId,
        channelId: schema.campaigns.discordChannelId,
        staging: schema.campaigns.staging
      })
      .from(schema.campaigns)
      .where(inArray(schema.campaigns.id, some))
      .all()) {
      out.set(`campaign:${row.id}`, {
        circleId: circleOf(row),
        campaignId: row.id,
        name: row.name,
        channelId: row.channelId,
        staging: row.staging === 1
      })
    }
  }
  for (const some of chunks(gameIds)) {
    for (const row of await d
      .select({
        id: schema.games.id,
        name: schema.games.name,
        circleId: schema.games.circleId,
        staging: schema.games.staging
      })
      .from(schema.games)
      .where(inArray(schema.games.id, some))
      .all()) {
      out.set(`board:${row.id}`, {
        circleId: circleOf(row),
        campaignId: null,
        name: row.name,
        channelId: null,
        staging: row.staging === 1
      })
    }
  }
  return out
}
