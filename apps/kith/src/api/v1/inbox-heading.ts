import type { InboxItem } from './inbox-schemas.ts'

/**
 * What each thing in an Inbox is called, and whether it is counted, said once for the Inbox, the
 * count in Kith.town's header and the one in a game site's (`./waiting.ts`). The page reads it too,
 * so it imports nothing but types.
 */
const and = new Intl.ListFormat('en', { type: 'conjunction' })

/** Names as somebody would say them: "Cleo", "Cleo and Sam". */
export const listed = (names: string[]): string => and.format(names)

/** Which of its campaign's sessions a title names: "Session 4" of "The Ember Court — Session 4". */
export function sessionOf(title: string, campaign: string): string | null {
  const start = `${campaign} — `
  return title.startsWith(start) ? title.slice(start.length) : null
}

/** A session in a sentence: "Session 4 of The Ember Court", or its own title where it has no other. */
export function spoken(title: string, campaign: string | null | undefined): string {
  const session = campaign ? sessionOf(title, campaign) : null
  return session ? `${session} of ${campaign}` : title
}

const PLACE: Record<Extract<InboxItem, { kind: 'place' }>['place'], (campaign: string) => string> =
  {
    in: name => `You’re in ${name}`,
    waitlisted: name => `You’re on the waitlist for ${name}`,
    declined: name => `Not this time for ${name}`,
    'left-out': name => `${name} started without a seat for you`
  }
const NEWS: Record<Extract<InboxItem, { kind: 'news' }>['what'], string> = {
  moved: 'has moved',
  changed: 'has changed',
  'called-off': 'is off',
  'back-on': 'is back on'
}

/** An item in one line. */
export function headingOf(item: InboxItem): string {
  const campaign = item.table?.name
  switch (item.kind) {
    case 'on-hold':
      return `${item.out.length > 0 ? listed(item.out) : 'Somebody'} can’t make ${spoken(item.session.title, campaign)}`
    case 'short':
      return `${spoken(item.session.title, campaign)} is short of players`
    case 'ask':
      return `${item.person.name} asks to join ${campaign ?? 'your campaign'}`
    case 'invited':
      return `${item.gm} invites you to play ${campaign ?? 'a campaign'}`
    case 'place':
      return PLACE[item.place](campaign ?? 'the campaign')
    case 'server-invite':
      return `Join ${item.circle} on Discord`
    case 'poll':
      return item.session
        ? `${spoken(item.session.title, campaign)} needs a new date`
        : `When can ${campaign ?? 'the campaign'} play its first session?`
    case 'find-date':
      return `Find a date for ${campaign ?? 'your campaign'}`
    case 'recap':
      return `Write up ${spoken(item.session.title, campaign)}`
    case 'new-recap':
      return `There’s a recap of ${item.session.title}`
    case 'news':
      return `${spoken(item.session.title, campaign)} ${NEWS[item.what]}`
    case 'site-gone':
      return `${campaign ?? 'This campaign'} was deleted on ${item.site}`
    case 'account-off':
      return `${item.who} has deactivated their Kith.town account`
    case 'answer': {
      const title = spoken(item.session.title, campaign)
      return item.countedIn ? `${title} is today` : `Are you coming to ${title}?`
    }
    case 'survey':
      return item.title
    case 'stop-sign':
      return item.person
        ? `${item.person.name} put up a Stop Sign at ${item.game}`
        : `A Stop Sign went up at ${item.game}`
    case 'suggestion':
      return `A suggestion for ${item.game}`
    case 'lines':
      return `New line or veil in ${item.game}`
  }
}

/**
 * Whether it still waits on them, for a count: a poll somebody has answered stays in the list to
 * change, but asks nothing more, nor does a session they are counted in on, and a deactivated account is only something to know.
 */
export const waitsIn = (item: InboxItem): boolean =>
  item.kind !== 'account-off' &&
  (item.kind !== 'answer' || !item.countedIn) &&
  (item.kind !== 'poll' || item.settles || !item.answered)
