import { howToIndexHtml, howToTopic, howToTopicHtml } from '@kithtown/core/how-to'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { HOW_TO } from '../../../src/how-to.ts'
import { Header } from '../components/Header.tsx'
import { usePageTitle } from '../title.ts'
import { NotFoundPage } from './NotFound.tsx'

/** How to use Kith.town: every topic, by who it is for. Open to everyone, so it wears the header itself. */
export function HowToUse() {
  return (
    <>
      <Header />
      <main className="page">
        <div className="page-head">
          <h1>How to use Kith.town</h1>
        </div>
        <Words html={howToIndexHtml(HOW_TO)} />
      </main>
    </>
  )
}

/** One topic of it. */
export function HowToTopicPage() {
  const { topic: slug } = useParams({ from: '/how-to-use/$topic' })
  const topic = howToTopic(HOW_TO, slug)
  usePageTitle(topic?.title)
  if (!topic) return <NotFoundPage />
  return (
    <>
      <Header />
      <main className="page">
        <div>
          <Link to="/how-to-use" className="muted">
            How to use Kith.town
          </Link>
          <h1>{topic.title}</h1>
        </div>
        <Words html={howToTopicHtml(HOW_TO, slug)} />
      </main>
    </>
  )
}

/** The kit's markup, whose links to Kith's own pages move within the app instead of loading it again. */
function Words({ html }: { html: string }) {
  const navigate = useNavigate()
  const follow = (event: MouseEvent) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    const href = (event.target as Element).closest('a')?.getAttribute('href')
    if (!href?.startsWith('/')) return
    event.preventDefault()
    void navigate({ to: href })
  }
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: it only hears its links, which Enter already clicks
    // biome-ignore lint/a11y/noStaticElementInteractions: the same
    // biome-ignore lint/security/noDangerouslySetInnerHtml: this repo's own words (src/how-to.ts), escaped by the kit
    <div onClick={follow} dangerouslySetInnerHTML={{ __html: html }} />
  )
}
