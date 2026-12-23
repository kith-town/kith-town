import { useQuery } from '@tanstack/react-query'
import { longDay } from '@kithtown/core'
import { inline } from '../markdown.tsx'
import { useHeldWhile } from '../together.ts'

/** One day of What's new: its date and what changed, as written in each change's title. */
interface Day {
  date: string
  items: string[]
}

/** A change's title as a line to read: with a capital first. */
const plain = (item: string) => item.replace(/^./, first => first.toUpperCase())

/**
 * What's new: what changed in Kith, a day at a time, newest first, from the
 * titles of the changes themselves (`/changelog.json`, written at build). For
 * somebody who drops in once a session and finds a button has moved.
 */
export function WhatsNew() {
  const days = useQuery({
    queryKey: ['changelog'],
    queryFn: async () => {
      const response = await fetch('/changelog.json')
      if (!response.ok) throw new Error(`Kith.town answered ${response.status}.`)
      return (await response.json()) as Day[]
    },
    staleTime: Number.POSITIVE_INFINITY
  })
  const together = useHeldWhile(days.isPending)
  return (
    <main className="page" {...together}>
      <h1>What’s new</h1>
      {days.error ? <p className="notice error">{days.error.message}</p> : null}
      {days.data?.length === 0 ? <p className="muted">Nothing yet.</p> : null}
      {days.data?.map(day => (
        <section key={day.date} id={day.date}>
          <h2>
            <time dateTime={day.date}>{longDay(day.date)}</time>
          </h2>
          <ul>
            {day.items.map(item => (
              <li key={item}>{inline(plain(item))}</li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  )
}
