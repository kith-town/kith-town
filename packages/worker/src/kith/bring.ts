// A campaign the site already keeps, put on Kith by its GM's press (see ./index.ts).
import { kithKnows } from './accounts'
import type { CampaignParts } from './campaigns'
import type { KithSideOf } from './connect'
import type { CampaignRefusal, CampaignRefusalCode } from './refusal'
import type { CampaignSite, KithCaller } from './site'
import { rowOf } from './site'

/** What came of a GM linking a campaign of theirs that was the site's own. */
export interface KithBrought extends KithSideOf {
  /** Kith has it ready, and links it once they sign in there. */
  readonly signIn?: true
}

/** Asks Kith for it again, from nothing: it answers the one it made before, if it did. */
export const bringer =
  ({
    sql,
    parts,
    starter,
    side,
    no
  }: {
    readonly sql: CampaignSite['sql']
    readonly parts: CampaignParts
    readonly starter: (me: KithCaller) => Parameters<CampaignParts['look']>[0]
    readonly side: (me: KithCaller, id: string) => Promise<KithSideOf>
    readonly no: (code: CampaignRefusalCode) => CampaignRefusal
  }) =>
  async (me: KithCaller, id: string): Promise<KithBrought> => {
    const unmet = { campaignId: null, table: null, why: 'setup', signIn: true } as const
    if ((await parts.linkOf(id)) !== null) return side(me, id)
    if (!(await kithKnows(sql, me.discordId))) return unmet
    if ((await parts.look(starter(me), { link: true })).away) throw no('away')
    const before = await rowOf(sql, id)
    await sql.run(
      `update kith_campaigns set asked_id = null, taken_off = null, let_alone = 0
       where id = ? and kith_campaign_id is null`,
      id
    )
    const answer = await parts.link(id, { retry: null })
    if (answer === 'linked') return side(me, id)
    if (((await rowOf(sql, id))?.asked_id ?? null) !== null) return unmet
    // As it was: what Kith made for it goes with it when it is deleted here.
    if (before !== null)
      await sql.run(
        `update kith_campaigns set asked_id = ?, taken_off = ?, let_alone = ?
         where id = ? and kith_campaign_id is null`,
        before.asked_id,
        before.taken_off,
        before.let_alone,
        id
      )
    throw no(answer === 'away' ? 'away' : 'notBrought')
  }
