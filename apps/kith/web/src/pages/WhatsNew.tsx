import { useQuery } from '@tanstack/react-query'
import { longDay } from '@kithtown/core'
import { inline } from '../markdown.tsx'
import { Ghosts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { SplitPage } from '../components/SplitPage.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { Unloaded } from '../components/Notice.tsx'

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
    <SplitPage
      name="What’s new"
      sideLabel="Days"
      side={
        <>
          <p className="side-line">What changed on Kith.town, newest first.</p>
          <SideNav label="Latest days">
            {days.data?.slice(0, 7).map(day => (
              <a key={day.date} href={`#${day.date}`}>
                {longDay(day.date)}
              </a>
            ))}
          </SideNav>
        </>
      }
    >
      <div className="stack halves-main reading" {...together}>
        <Ghosts when={together} of="words" />
        <Unloaded what="What’s new" query={days} />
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
      </div>
    </SplitPage>
  )
}
