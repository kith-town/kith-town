import type {
  CampaignChange,
  CampaignChanged,
  CampaignCopy,
  CampaignPerson,
  SiteCampaignBody
} from './index'
import { refuse } from './testing-answers'

/** Kith's own id for whoever signs in as `id`. */
export const kithId = (id: string): string => `p${id}`

/** A site's copy of the fake Kith's campaign (`./testing.ts`): the first one, and what changes make of it. */
const named = (id: string): CampaignPerson => ({
  person: kithId(id),
  ...(id.startsWith('account:') ? { accountId: id.slice(8) } : { discordId: id }),
  name: `Player ${id}`,
  avatarUrl: null
})
const isThem = (who: CampaignPerson, id: string): boolean => who.person === named(id).person

/** The copy a site is answered as it links one. */
export const firstCopy = (
  campaignId: string,
  gm: string,
  sent: SiteCampaignBody & Required<Pick<SiteCampaignBody, 'site'>>,
  name: string
): CampaignCopy => ({
  link: crypto.randomUUID(),
  number: 1,
  campaignId,
  siteCampaignId: sent.siteCampaignId.trim(),
  name,
  state: 'running',
  shown: true,
  gm: named(gm),
  players: sent.site.players.map(({ person }) => named(person)),
  invite: crypto.randomUUID(),
  channel: null
})

/** A change to the copy, or why not, as Kith refuses it. */
export function changed(
  copy: CampaignCopy,
  viewer: string,
  asked: CampaignChange
): CampaignChanged | Response {
  const answer = (
    outcome: CampaignChanged['outcome'],
    next: Partial<CampaignCopy> | null = {}
  ): CampaignChanged => ({
    outcome,
    copy: next && { ...copy, ...next, number: copy.number + 1 }
  })
  const runs = isThem(copy.gm, viewer)
  const without = (id: string) => copy.players.filter(({ person }) => person !== id)
  if (asked.change === 'join') {
    if (asked.invite !== undefined && asked.invite !== copy.invite) return refuse(409, 'conflict')
    if (runs || copy.players.some(who => isThem(who, viewer))) return answer('done')
    return answer('done', { players: [...copy.players, named(viewer)] })
  }
  if (asked.change === 'leave')
    return runs
      ? refuse(409, 'conflict')
      : answer('done', { players: without(named(viewer).person) })
  if (!runs) return refuse(403, 'forbidden')
  switch (asked.change) {
    case 'remove':
      return answer('done', { players: without(asked.person) })
    case 'rename':
      return answer('done', { name: asked.name })
    case 'hand-over': {
      const next = copy.players.find(({ person }) => person === asked.person)
      if (next === undefined) return refuse(409, 'conflict')
      return answer('done', { gm: next, players: [...without(next.person), copy.gm] })
    }
    case 'new-invite':
      return answer('done', asked.replaces === copy.invite ? { invite: crypto.randomUUID() } : {})
    default:
      return answer('removed', null)
  }
}
