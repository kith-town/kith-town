import { LLM_STATEMENT } from '@kithtown/core'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { SAFETY_CREDIT_IDS } from '../../../src/safety-credits.ts'
import { Header } from '../components/Header.tsx'
import { SafetyCreditLine } from '../components/SafetyCreditLine.tsx'
import { Ghosts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { SplitPage } from '../components/SplitPage.tsx'
import { Failed } from '../components/Notice.tsx'

/** One run of a paragraph, as `/about.json` ships it (`AboutRun` in @kithtown/core). */
type Run = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

interface AboutText {
  heading: string
  paragraphs: Run[][]
}

/**
 * About: who makes Kith.town. The words are Jrvs's one "About the dev" bio,
 * shared by every family site and written at build into `/about.json`
 * (vite.config.ts), and the kit's LLM statement; this page only gives them Kith's look. Anybody may read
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
  const together = useHeldWhile(about.isPending)
  return (
    <>
      <Header coal />
      <SplitPage name="About Kith.town">
        <div className="stack halves-main reading" {...together}>
          <Ghosts when={together} of="words" />
          <p className="side-tagline">
            I made Kith.town, and it’s free. See the public campaigns in the{' '}
            <Link to="/slideshow">slideshow</Link>.
          </p>
          {about.error ? <Failed>{about.error.message}</Failed> : null}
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
            <h2>Special thanks to</h2>
            <p>Kith.town’s safety tools are based on these.</p>
            <ul>
              {SAFETY_CREDIT_IDS.map(id => (
                <li key={id}>
                  <SafetyCreditLine id={id} />
                </li>
              ))}
            </ul>
            <p>
              How they work on Kith.town:{' '}
              <Link to="/how-to-use/$topic" params={{ topic: 'play-it-safe' }}>
                Play it safe
              </Link>
              .
            </p>
          </section>
          <section>
            <h2>{LLM_STATEMENT.heading}</h2>
            {LLM_STATEMENT.paragraphs.map(paragraph => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </section>
          <section>
            <h2>Get in touch</h2>
            <p>
              Write to <a href="mailto:admin@kith.town">admin@kith.town</a>, or{' '}
              <Link to="/feedback">suggest or report something</Link>.
            </p>
          </section>
        </div>
      </SplitPage>
    </>
  )
}
