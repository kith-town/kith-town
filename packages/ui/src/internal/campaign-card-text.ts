import type { CampaignCardData } from './campaign-card-data'

/** A web address (https, http or relative) as it is, or none: never `javascript:` or the like. */
export function safeUrl(url: string | null): string | undefined {
  if (!url) return undefined
  // A browser drops control characters from an address, so `java\tscript:` is a scheme to it.
  const read = [...url].filter(ch => ch > ' ').join('')
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(read)?.[1]?.toLowerCase()
  return scheme === undefined || scheme === 'https' || scheme === 'http' ? url : undefined
}

/** A URL as it is, with only what could end the CSS string it sits in escaped. */
export function cssString(url: string): string {
  return url.replace(/[\\"\n\r\f]/g, ch => `\\${ch.charCodeAt(0).toString(16)} `)
}

/** The first letter of the name, past any "The" or "A", for a campaign with no logo. */
export function initial(name: string): string {
  const words = name.trim()
  return [...words.replace(/^(the|an?)\s+/i, '')][0]?.toUpperCase() ?? ''
}

/** Up to two letters for a person's dot: "Ada Grey" is AG, "rook" is R. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return letters.map(word => [...(word ?? '')][0]?.toUpperCase() ?? '').join('')
}

/** The word on a campaign's card: "Accepting signups" only for a reader who could join it. */
export type CampaignWord = 'open' | 'forming' | 'running' | 'break' | 'concluded'

export function campaignWord(game: CampaignCardData): CampaignWord {
  if (game.concluded) return 'concluded'
  if (game.state === 'HIATUS') return 'break'
  const within = game.mine === true || game.role !== undefined || game.seated === true
  const free = game.capacity === null || game.players < game.capacity
  if (game.open && free && !within) return 'open'
  return game.state === 'FORMING' ? 'forming' : 'running'
}

/** What the button to Kith.town says: for a GM, what there is to do there next. */
export function goLabel(
  says: Readonly<Record<'kithLabel' | 'scheduleLabel' | 'againLabel', string>>,
  game: CampaignCardData
): string {
  if (game.again) return says.againLabel
  if (game.role !== 'gm' || game.concluded) return says.kithLabel
  return game.next === null ? says.scheduleLabel : says.kithLabel
}
