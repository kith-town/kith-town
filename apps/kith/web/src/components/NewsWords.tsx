import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { spoken, stamp, time } from '../format.ts'
import type { InboxItem } from '../inbox.ts'

type News = Extract<InboxItem, { kind: 'news' }>

const NOW = {
  moved: 'has moved',
  changed: 'has changed',
  'called-off': 'is off',
  'back-on': 'is back on'
}

export const newsTitle = ({ session, table, what }: News): string =>
  `${spoken(session.title, table?.name)} ${NOW[what]}`

/** What is new about a session, in the Inbox: when it is now, and when it was. */
export function NewsWords({
  item: { what, session, from, endsAt, place, canAnswer }
}: {
  item: News
}): ReactNode {
  const was = from ? ` It was ${stamp(from)}.` : ''
  const also = `${endsAt ? ` It ends at ${time(endsAt)}.` : ''}${place ? ` It’s at ${place}.` : ''}`
  const at = stamp(session.startsAt)
  if (what === 'called-off')
    return from
      ? `It’s been called off. It was ${stamp(from)}, and had moved to ${at}.`
      : `It was ${at}. It’s been called off.`
  if (what === 'changed') return `It’s still on ${at}.${also}`
  const lead = what === 'back-on' ? 'It’s happening after all:' : from ? 'It’s now' : 'It’s back to'
  const now = `${lead} ${at}.${was}${also}`
  if (!canAnswer) return now
  return (
    <>
      {now} Can’t make it? <Link to="/agenda">Say so on your Agenda</Link>
    </>
  )
}
