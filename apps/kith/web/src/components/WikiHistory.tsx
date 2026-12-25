import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { stamp } from '../format.ts'
import { Markdown } from '../markdown.tsx'
import { useWikiEdit, useWikiEdits, useWikiHistory, type WikiEdit, type WikiPage } from '../wiki.ts'
import { Failed, Unloaded } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { HiddenEye, HiddenMark } from './WikiBits.tsx'

/** Every save of a page, newest first: any can be read, and put back by whoever may write it. */
export function WikiHistory({ slug, page }: { slug: string; page: WikiPage }) {
  const history = useWikiHistory(slug, page.slug, true)
  return (
    <section className="panel">
      <h2 className="panel-head label">History</h2>
      <Unloaded what="Its history" query={history} />
      <ul className="wiki-saves">
        {history.data?.edits.map(edit => (
          <Save key={edit.id} slug={slug} page={page} edit={edit} />
        ))}
      </ul>
    </section>
  )
}

function Save({ slug, page, edit }: { slug: string; page: WikiPage; edit: WikiEdit }) {
  const [reading, setReading] = useState(false)
  const old = useWikiEdit(slug, page.slug, edit.id, reading)
  const { putBack } = useWikiEdits(slug)
  const which = `${edit.by?.name ?? 'Somebody who left'}, ${stamp(edit.at)}`
  return (
    <li>
      <span>{which}</span>
      {edit.gmOnly ? <HiddenMark /> : null}
      <Button
        className="past-name"
        expanded={reading}
        label={`${reading ? 'Close' : 'Read'}: ${which}`}
        onClick={() => setReading(!reading)}
      >
        {reading ? 'Close' : 'Read'}
      </Button>
      {page.mayWrite && !edit.current ? (
        <SendButton
          className="past-name"
          label={`Put this back: ${which}`}
          sending={putBack.isPending}
          onClick={() => putBack.mutate({ page: page.slug, edit: edit.id, base: page })}
        >
          Put this back
        </SendButton>
      ) : null}
      {putBack.error ? <Failed>{putBack.error.message}</Failed> : null}
      {reading ? (
        <div className="wiki-theirs">
          <Unloaded what="That save" query={old} />
          {old.data ? (
            <>
              <h3>{old.data.title}</h3>
              {old.data.summary ? <p className="wiki-lead">{old.data.summary}</p> : null}
              <Markdown source={old.data.body} />
              {old.data.gmNotes ? (
                <>
                  <p className="wiki-hidden">
                    <HiddenEye />
                    GM notes
                  </p>
                  <Markdown source={old.data.gmNotes} />
                </>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </li>
  )
}
