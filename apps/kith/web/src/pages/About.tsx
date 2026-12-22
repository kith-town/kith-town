import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Header } from '../components/Header.tsx'

/** One run of a paragraph, as `/about.json` ships it (`AboutRun` in @kithtown/core). */
type Run = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

interface AboutText {
  heading: string
  paragraphs: Run[][]
}

/**
 * About: who makes Kith.town. The words are Jrvs's one "About the dev" bio,
 * shared by every family site and written at build into `/about.json`
 * (vite.config.ts); this page only gives it Kith's look. Anybody may read
 * it, signed in or not, so it wears the header itself (router.tsx).
 */
export function About() {
  const about = useQuery({
    queryKey: ['about'],
    queryFn: async () => {
      const response = await fetch('/about.json')
      if (!response.ok) throw new Error(`Kith.town answered ${response.status}.`)
      return (await response.json()) as AboutText
    },
    staleTime: Number.POSITIVE_INFINITY
  })
  return (
    <>
      <Header />
      <main className="page about">
        <div className="page-head">
          <h1>About Kith.town</h1>
        </div>
        <p className="lede">
          Kith.town is a one-person project: built for my own table first, and free for any GM.
          Here’s the person.
        </p>
        {about.isPending ? <p className="muted">Loading…</p> : null}
        {about.error ? <p className="notice error">{about.error.message}</p> : null}
        {about.data ? (
          <section>
            <h2>{about.data.heading}</h2>
            {about.data.paragraphs.map((runs, i) => (
              // A paragraph has no id of its own, and the list never reorders.
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed text, read once
              <p key={i}>
                {runs.map((run, j) =>
                  run.kind === 'link' ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed text, read once
                    <a key={j} href={run.href}>
                      {run.text}
                    </a>
                  ) : (
                    run.text
                  )
                )}
              </p>
            ))}
          </section>
        ) : null}
        <section>
          <h2>Get in touch</h2>
          <p>
            Write to <a href="mailto:admin@kith.town">admin@kith.town</a>, or{' '}
            <Link to="/feedback">suggest or report something</Link>.
          </p>
        </section>
      </main>
    </>
  )
}
