// A campaign's stop sign as its page presses it, on a site that keeps it in `stopsInD1`
// (see ./connect.ts). The rules are ./stop's.
import type { KithBinding } from '@kithtown/client'
import type { CampaignRefusal, CampaignRefusalCode } from './refusal'
import { pressKithStop, resumeKithStop } from './session'
import { type KithCaller, type SiteCampaign, SOMEONE, type StopStore } from './site'
import {
  liftStop,
  pressStop,
  type StopAlert,
  type StopSeen,
  stopSeen,
  stopTaken,
  tellStop
} from './stop'

/** A campaign's stop sign, where no live room keeps it. */
export interface CampaignStop {
  /** As they see it now, or null while it is down. */
  seen(me: KithCaller, id: string): Promise<StopSeen | null>
  /** Anybody in it presses it: up here, told on Kith, and what came of the alert. */
  press(me: KithCaller, id: string): Promise<StopAlert & { readonly at: number }>
  /** Take down the one that went up at `at`. */
  lift(me: KithCaller, id: string, at: number): Promise<void>
}

interface Needs {
  readonly stops: StopStore
  readonly kith: KithBinding | undefined
  linkOf(id: string): Promise<string | null>
  /** The campaign, refused to anybody not in it. */
  inIt(me: KithCaller, id: string): Promise<SiteCampaign>
  /** A refusal in the site's words. */
  no(code: CampaignRefusalCode): CampaignRefusal
  /** Finished though the page closes. */
  finished<T>(work: Promise<T>): Promise<T>
}

export function campaignStop({ stops, kith, linkOf, inIt, no, finished }: Needs): CampaignStop {
  return {
    async seen(me, id) {
      const { gm } = await inIt(me, id)
      return stopSeen(await stops.read(id), {
        account: me.accountId,
        runs: gm === me.accountId
      })
    },
    async press(me, id) {
      const { gm } = await inIt(me, id)
      const { accountId: account } = me
      const press = { id: crypto.randomUUID(), account, name: me.name?.trim() || SOMEONE, gm }
      const work = async () => {
        // Here first: it needs neither Kith nor Discord.
        const up = await stops.change(id, state => pressStop(state, press, Date.now()))
        const link = await linkOf(id)
        const { kithId, ...told } = await tellStop({
          press: link === null ? null : () => pressKithStop(kith, me.discordId, link, up.id),
          post: async () => 'no'
        })
        if (kithId !== null)
          await stops.change(id, state => ({ state: stopTaken(state, up.id, kithId) }))
        return { at: up.state.at ?? Date.now(), ...told }
      }
      return finished(work())
    },
    async lift(me, id, at) {
      const { gm } = await inIt(me, id)
      const viewer = { account: me.accountId, runs: gm === me.accountId }
      const work = async () => {
        const { ids } = await stops.change(id, state => {
          const lifted = liftStop(state, viewer, at)
          if (lifted === null) throw no('notYourStop')
          return lifted
        })
        const link = await linkOf(id)
        if (ids.length === 0 || link === null) return
        // Not taken there now, Kith finds it out as it next tells this site.
        await resumeKithStop(kith, me.discordId, link, ids).catch(error =>
          console.warn('[stop sign] Kith.town did not take it down', error)
        )
      }
      return finished(work())
    }
  }
}
