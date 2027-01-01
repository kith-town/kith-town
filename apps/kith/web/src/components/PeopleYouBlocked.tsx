import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useBlock, useBlocked } from '../blocks.ts'
import { Face } from './Face.tsx'
import { Failed, Unloaded } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'

/** Who you blocked, on Account, each with the way back and the campaigns you are both in still. */
export function PeopleYouBlocked() {
  const blocked = useBlocked()
  const block = useBlock()
  const [said, setSaid] = useState('')
  if (!blocked.data) return <Unloaded what="Who you blocked" query={blocked} />
  const people = blocked.data.blocked
  return (
    <section className="panel" id="blocked">
      <h2 className="panel-head label">People you blocked</h2>
      {people.length ? (
        <ul className="short-rows">
          {people.map(({ person, together }) => (
            <li key={person.id}>
              <Face person={person} />
              <div className="short-row-words">
                <strong>{person.name}</strong>
                {together.length ? (
                  <p className="muted">
                    Still both in{' '}
                    {together.map((campaign, at) => (
                      <span key={campaign.id}>
                        {at === 0 ? '' : ', '}
                        <Link to="/campaigns/$slug/party" params={{ slug: campaign.id }}>
                          {campaign.name}
                        </Link>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
              <div className="short-row-acts">
                <SendButton
                  size="sm"
                  label={`Unblock ${person.name}`}
                  sending={block.isPending && block.variables.userId === person.id}
                  onClick={() => {
                    setSaid('')
                    block.mutate(
                      { userId: person.id, on: false },
                      { onSuccess: () => setSaid(`${person.name} is unblocked.`) }
                    )
                  }}
                >
                  Unblock
                </SendButton>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="panel-body stack gap-8">
        <p className="muted">
          {people.length ? '' : 'Nobody. '}You and somebody you block don’t see or join each other’s
          campaigns. They aren’t told.
        </p>
        <p role="status">{said}</p>
        {block.error ? <Failed>{block.error.message}</Failed> : null}
      </div>
    </section>
  )
}
