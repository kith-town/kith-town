import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { ConductForm } from '../components/ConductForm.tsx'
import { type YourConduct, useSaveYourConduct, useYourConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'
import { useOpening } from '../opening.ts'
import { useTogether } from '../together.ts'
import { SplitPage } from '../components/SplitPage.tsx'

/**
 * Codes of conduct, for everyone signed in: yours to write, shown on every
 * campaign you GM, and the ones of the campaigns you play in. There is no
 * site-wide one (Jrvs, Dec 23).
 */
export function Conduct() {
  const { data, error } = useYourConduct()
  const together = useTogether()
  return (
    <SplitPage
      name="Code of conduct"
      sideLabel="About it"
      side={
        <p className="side-line">
          How you like to play, for the campaigns you run, and what the GMs of those you play in
          have written.
        </p>
      }
    >
      <div className="stack halves-main" {...together}>
        {error ? <p className="notice error">{error.message}</p> : null}
        {data ? (
          <>
            <Yours body={data.yours} />
            <Playing playing={data.playing} />
          </>
        ) : null}
      </div>
    </SplitPage>
  )
}

function Yours({ body }: { body: string | null }) {
  const save = useSaveYourConduct()
  const [writing, setWriting] = useState(false)
  const { opener, opened } = useOpening(writing)
  return (
    <section className="panel">
      <h2 className="panel-head label">Yours</h2>
      <div ref={opened} className="panel-body stack">
        <p className="muted">
          Every campaign you run shows it. For one campaign alone, write that campaign’s own on its
          Page tab.
        </p>
        {writing ? (
          <ConductForm
            id="your-conduct"
            label="Your code of conduct"
            saved={body ?? ''}
            save={save}
            onDone={() => setWriting(false)}
          />
        ) : (
          <>
            {body === null ? (
              <p>You haven’t written one yet.</p>
            ) : (
              <div className="prose">
                <Markdown source={body} />
              </div>
            )}
            <div className="row">
              <Button
                ref={opener()}
                onClick={() => {
                  save.reset()
                  setWriting(true)
                }}
              >
                {body === null ? 'Write yours' : 'Change it'}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

/** Each GM's once, naming the campaigns it is for, then each campaign's own. */
function Playing({ playing }: { playing: YourConduct['playing'] }) {
  const gms = new Map<string, { name: string; body: string; campaigns: typeof playing }>()
  for (const campaign of playing)
    for (const { id, name, body } of campaign.gms) {
      const gm = gms.get(id) ?? { name, body, campaigns: [] }
      gm.campaigns.push(campaign)
      gms.set(id, gm)
    }
  return (
    <>
      {[...gms].map(([id, gm]) => (
        <section className="panel" key={id}>
          <h2 className="panel-head label">From {gm.name}</h2>
          <div className="panel-body stack">
            <p className="muted">
              For{' '}
              {gm.campaigns.map((campaign, i) => (
                <span key={campaign.slug}>
                  {i === 0 ? '' : i === gm.campaigns.length - 1 ? ' and ' : ', '}
                  <Link to="/games/$slug" params={{ slug: campaign.slug }}>
                    {campaign.name}
                  </Link>
                </span>
              ))}
            </p>
            <div className="prose">
              <Markdown source={gm.body} />
            </div>
          </div>
        </section>
      ))}
      {playing.map(({ slug, name, campaign }) =>
        campaign === null ? null : (
          <section className="panel" key={slug}>
            <div className="panel-head label">
              <h2>For {name}</h2>
              <Link to="/games/$slug" params={{ slug }}>
                Open its page
              </Link>
            </div>
            <div className="panel-body prose">
              <Markdown source={campaign} />
            </div>
          </section>
        )
      )}
    </>
  )
}
