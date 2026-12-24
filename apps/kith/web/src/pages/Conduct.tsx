import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { ConductForm } from '../components/ConductForm.tsx'
import { useSaveYourConduct, useYourConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'
import { useOpening } from '../opening.ts'
import { Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { SplitPage } from '../components/SplitPage.tsx'
import { Unloaded } from '../components/Notice.tsx'

/**
 * Your own code of conduct, to write: every campaign you GM shows it. A GM's is
 * read on their campaigns' pages and nowhere else, and there is no site-wide
 * one (Jrvs, Dec 23), so only the account page and the guide link here.
 */
export function Conduct() {
  const conduct = useYourConduct()
  const together = useTogether()
  return (
    <SplitPage
      name="Your code of conduct"
      sideLabel="About it"
      side={<p className="side-line">How you like to play, for the campaigns you run.</p>}
    >
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} of="words" />
        <Unloaded what="Your code of conduct" query={conduct} />
        {conduct.data ? <Yours body={conduct.data.yours} /> : null}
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
