import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useSaveYourConduct, useYourConduct } from '../conduct.ts'
import { Markdown } from '../markdown.tsx'
import { useOpening } from '../opening.ts'
import { ConductForm } from './ConductForm.tsx'
import { Unloaded } from './Notice.tsx'

/** Your own code of conduct, on Account: every campaign you GM shows it, and it is read nowhere else (Jrvs, Dec 23). */
export function YourConduct() {
  const conduct = useYourConduct()
  return conduct.data ? (
    <Yours body={conduct.data.yours} />
  ) : (
    <Unloaded what="Your code of conduct" query={conduct} />
  )
}

function Yours({ body }: { body: string | null }) {
  const save = useSaveYourConduct()
  const [writing, setWriting] = useState(false)
  const { opener, opened } = useOpening(writing)
  return (
    <section className="panel" id="conduct">
      <h2 className="panel-head label">Your code of conduct</h2>
      <div ref={opened} className="panel-body stack">
        <p className="muted">
          How you like to play. Every campaign you run shows it. For one campaign alone, write that
          campaign’s own in its Settings.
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
                {body === null ? 'Write yours' : 'Edit code of conduct'}
              </Button>
            </div>
          </>
        )}
      </div>
    </section>
  )
}
