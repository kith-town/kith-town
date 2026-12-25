import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { readerDay } from '@kithtown/core'
import { inline } from '../markdown.tsx'
import { Ghosts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { SplitPage } from '../components/SplitPage.tsx'
import { SideNav } from '../components/SideNav.tsx'
import { Unloaded } from '../components/Notice.tsx'

const KINDS = [
  ['new', 'New'],
  ['improved', 'Improved'],
  ['fixed', 'Fixed']
] as const

/** A title's typed apostrophes, as the rest of the site sets them. */
const curly = (text: string) => text.replace(/(?<=\p{L})'(?=\p{L})/gu, '’')

/** One day of What's new: its date and what changed. */
interface Day {
  date: string
  notes: { kind: (typeof KINDS)[number][0]; text: string }[]
}

/**
 * What's new: what changed in Kith, a day at a time, newest first, from the
 * notes written with the changes (`/release-notes.json`, made at build). For
 * somebody who drops in once a session and finds a button has moved.
 */
export function WhatsNew() {
  const days = useQuery({
    queryKey: ['changelog'],
    queryFn: async () => {
      const response = await fetch('/release-notes.json')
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
        <SideNav label="Latest days" beside>
          {days.data?.slice(0, 7).map(day => (
            <a key={day.date} href={`#${day.date}`}>
              {readerDay(day.date)}
            </a>
          ))}
        </SideNav>
      }
    >
      <div className="stack halves-main reading" {...together}>
        <Ghosts when={together} of="words" />
        <Unloaded what="What’s new" query={days} />
        {days.data?.length === 0 ? <p className="muted">Nothing yet.</p> : null}
        {days.data?.map(day => (
          <section key={day.date} id={day.date}>
            <h2>
              <time dateTime={day.date}>{readerDay(day.date)}</time>
            </h2>
            {KINDS.map(([kind, name]) => {
              const notes = day.notes.filter(note => note.kind === kind)
              return notes.length ? (
                <Fragment key={kind}>
                  <h3>{name}</h3>
                  <ul>
                    {notes.map(({ text }) => (
                      <li key={text}>{inline(curly(text))}</li>
                    ))}
                  </ul>
                </Fragment>
              ) : null
            })}
          </section>
        ))}
      </div>
    </SplitPage>
  )
}
