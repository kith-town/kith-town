import { howToIndexHtml, howToTopic, howToTopicHtml } from '@kithtown/core/how-to'
import { Link, useNavigate, useParams } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { HOW_TO } from '../../../src/how-to.ts'
import { Header } from '../components/Header.tsx'
import { usePageTitle } from '../title.ts'
import { NotFoundPage } from './NotFound.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import { SideNav } from '../components/SideNav.tsx'

/** How to use Kith.town: every topic, by who it is for. Open to everyone, so it wears the header itself. */
export function HowToUse() {
  return (
    <>
      <Header coal />
      <SplitPage
        name="How to use Kith.town"
        sideLabel="In short"
        side={<p className="side-tagline">What each part does, by who it is for.</p>}
      >
        <div className="stack halves-main">
          <Words html={howToIndexHtml(HOW_TO)} />
        </div>
      </SplitPage>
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
      <Header coal />
      <SplitPage
        name={topic.title}
        over={
          <Link to="/how-to-use" className="halves-back">
            How to use Kith.town
          </Link>
        }
        sideLabel="Topics"
        side={<Topics />}
      >
        <div className="stack halves-main reading">
          <Words html={howToTopicHtml(HOW_TO, slug)} />
        </div>
      </SplitPage>
    </>
  )
}

/** Every topic, by who it is for, the open one marked. */
function Topics() {
  return (
    <SideNav label="Topics">
      {Object.entries(HOW_TO.groups).map(([group, name]) => (
        <div key={group}>
          <h2>{name}</h2>
          {HOW_TO.topics
            .filter(topic => topic.group === group)
            .map(topic => (
              <Link
                key={topic.slug}
                to="/how-to-use/$topic"
                params={{ topic: topic.slug }}
                activeProps={{ 'aria-current': 'page' }}
              >
                {topic.title}
              </Link>
            ))}
        </div>
      ))}
    </SideNav>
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
