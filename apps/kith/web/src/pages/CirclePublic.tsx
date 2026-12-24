import { useParams } from '@tanstack/react-router'
import { ApiError, useCirclePublicPage, useMe } from '../api.ts'
import { signInHref } from '../signin.ts'
import { usePageTitle } from '../title.ts'
import { Header } from '../components/Header.tsx'
import { GameCard } from './Games.tsx'
import { NotFoundPage } from './NotFound.tsx'
import { SplitPage } from '../components/SplitPage.tsx'
import { Unloaded } from '../components/Notice.tsx'

/**
 * A circle's public page, `/c/<slug>`: its name and the tables of it you may
 * see, each opening to its own page. Signed out, that is its public tables;
 * the rest show only to the people in them, so the page says how many.
 */
export function CirclePublic() {
  const { slug } = useParams({ from: '/c/$slug' })
  const circle = useCirclePublicPage(slug)
  const me = useMe().data
  usePageTitle(circle.data?.name)
  if (circle.error instanceof ApiError && circle.error.status === 404) return <NotFoundPage />
  if (circle.data === undefined && circle.errorUpdateCount > 0) return <Broken circle={circle} />
  const data = circle.data
  const live = data?.games.filter(g => g.state !== 'CONCLUDED') ?? []
  const done = data?.games.filter(g => g.state === 'CONCLUDED') ?? []
  return (
    <>
      <Header coal />
      <SplitPage
        name={data?.name ?? '\u00a0'}
        sideLabel="The circle"
        side={
          <p className="side-line">
            {data
              ? `A circle on Kith.town, with ${data.games.length === 1 ? 'one campaign' : `${data.games.length || 'no'} campaigns`} you can see.`
              : null}
          </p>
        }
      >
        <div className="stack halves-main" aria-busy={circle.isPending}>
          {data ? (
            <>
              {data.games.length === 0 && data.hidden === 0 ? (
                <p className="empty">It has no campaigns yet.</p>
              ) : null}
              {data.games.length === 0 && data.hidden > 0 ? (
                <p className="empty">
                  None of its campaigns show to you yet.{' '}
                  {me && !me.signedIn ? (
                    <>
                      Most show only to the people in them, so <a href={signInHref()}>sign in</a>.
                    </>
                  ) : null}
                </p>
              ) : null}
              {live.length ? (
                <div className="grid">
                  {live.map(game => (
                    <GameCard key={game.slug} game={game} />
                  ))}
                </div>
              ) : null}
              {data.hidden > 0 && data.games.length > 0 ? (
                <p className="muted">
                  {data.hidden === 1
                    ? 'One more campaign shows'
                    : `${data.hidden} more campaigns show`}{' '}
                  only to the people in them.
                </p>
              ) : null}
              {done.length ? (
                <section className="stack" style={{ gap: 16 }}>
                  <h2>Concluded</h2>
                  <div className="grid">
                    {done.map(game => (
                      <GameCard key={game.slug} game={game} />
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}
        </div>
      </SplitPage>
    </>
  )
}

function Broken({ circle }: { circle: ReturnType<typeof useCirclePublicPage> }) {
  return (
    <>
      <Header coal />
      <SplitPage name="Kith.town couldn’t load this circle">
        <div className="stack halves-main">
          <Unloaded what="This circle" query={circle} />
        </div>
      </SplitPage>
    </>
  )
}
