// What a campaign's Safety tab on a game site reads and writes (see ./index.ts).
//
// Kith.town keeps all of it: the lines and veils, the codes of conduct and the
// suggestion box. A site passes on who is asking and keeps nothing, and it must
// not log a change either: nobody is ever told who added a line.
import type { KithBinding, KithClient } from '@kithtown/client'
import type { CampaignSafety, SafetyChange } from '@kithtown/core/kith'
import { LINE_MAX, SUGGESTION_MAX } from '@kithtown/core/kith'
import { siteGateway } from './gateway'
import { passOn, refuse } from './refusal'

const LINE_ID = /^[A-Za-z0-9_-]{1,80}$/

/** Words as they are kept: trimmed, or null when there are none or too many. */
function words(raw: unknown, max: number): string | null {
  const text = typeof raw === 'string' ? raw.trim() : ''
  return text === '' || text.length > max ? null : text
}

/** A change the page sent, checked, or null when it is ill-formed. */
export function safetyChangeOf(raw: unknown): SafetyChange | null {
  const { act, kind, id, body, anonymous } = (raw ?? {}) as Record<string, unknown>
  if (act === 'remove') return typeof id === 'string' && LINE_ID.test(id) ? { act, id } : null
  if (act === 'add' || act === 'change') {
    const line = words(body, LINE_MAX)
    if (line === null || (kind !== 'line' && kind !== 'veil')) return null
    if (act === 'add') return { act, kind, body: line }
    return typeof id === 'string' && LINE_ID.test(id) ? { act, id, kind, body: line } : null
  }
  if (act === 'suggest') {
    const said = words(body, SUGGESTION_MAX)
    // Unsaid, it is anonymous: a name goes with it only when they chose that.
    return said === null ? null : { act, body: said, anonymous: anonymous !== false }
  }
  return null
}

async function make(client: KithClient, campaignId: string, change: SafetyChange): Promise<void> {
  if (change.act === 'add')
    await client.addLine(campaignId, { kind: change.kind, body: change.body })
  else if (change.act === 'change')
    await client.changeLine(campaignId, change.id, { kind: change.kind, body: change.body })
  else if (change.act === 'remove') await client.removeLine(campaignId, change.id)
  else await client.suggest(campaignId, { body: change.body, anonymous: change.anonymous })
}

/**
 * The linked Kith campaign's safety tools as `viewer` has them there, once
 * `change` is made if there is one. Only somebody in the campaign on Kith has them. Refuses
 * `notLinked`, `unreachable` or Kith's own `kith` (a {@link KithRefusal}).
 * A change Kith took is never answered as a refusal: should the read after it
 * fail, the answer is null.
 */
export async function kithSafety(
  kith: KithBinding | undefined,
  viewer: string,
  campaignId: string | null,
  change: SafetyChange | null = null
): Promise<CampaignSafety | null> {
  if (campaignId === null) throw refuse('notLinked')
  if (kith === undefined) throw refuse('unreachable')
  const client = siteGateway(kith, viewer)
  if (change !== null) {
    try {
      await make(client, campaignId, change)
    } catch (error) {
      throw passOn(error)
    }
  }
  try {
    const [{ lines, mayRemove }, { campaign, gms }] = await Promise.all([
      client.lines(campaignId),
      client.conduct(campaignId)
    ])
    return {
      campaignId,
      lines,
      runs: mayRemove,
      conduct: { campaign, gms: gms.map(({ name, body }) => ({ name, body })) }
    }
  } catch (error) {
    if (change !== null) return null
    throw passOn(error)
  }
}
