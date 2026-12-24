import { queryOptions } from '@tanstack/react-query'
import type { CampaignSafety, SafetyChange, SafetyLine } from '@kithtown/core/kith'
import { api } from './api.ts'

/** The list as every read and change of it answers. */
interface Lines {
  lines: SafetyLine[]
  mayRemove: boolean
}

const home = (slug: string) => `/api/v1/homes/${encodeURIComponent(slug)}`

const kept = (slug: string, { lines, mayRemove }: Lines): CampaignSafety => ({
  campaignId: slug,
  lines,
  runs: mayRemove,
  // The page draws its own (`SafetyTab`).
  conduct: { campaign: null, gms: [] }
})

/** A campaign's list. The page and `<st-safety>` both ask as the tab opens: the second has the first's answer. */
export const safetyOf = (slug: string) =>
  queryOptions({
    queryKey: ['lines', slug],
    queryFn: async () => kept(slug, await api<Lines>(`${home(slug)}/lines`)),
    staleTime: 5_000,
    retry: false
  })

/** Makes one change to a campaign's safety tools, and answers how they are now, where that says. */
export async function changeSafety(
  slug: string,
  change: SafetyChange
): Promise<CampaignSafety | null> {
  if (change.act === 'suggest') {
    const { body, anonymous } = change
    await api(`${home(slug)}/suggestions`, { method: 'POST', body: { body, anonymous } })
    return null
  }
  const lines = `${home(slug)}/lines`
  if (change.act === 'add') {
    const { kind, body } = change
    return kept(slug, await api<Lines>(lines, { method: 'POST', body: { kind, body } }))
  }
  const line = `${lines}/${encodeURIComponent(change.id)}`
  if (change.act === 'remove')
    return kept(slug, await api<Lines>(line, { method: 'DELETE', body: {} }))
  const { kind, body } = change
  return kept(slug, await api<Lines>(line, { method: 'PUT', body: { kind, body } }))
}
