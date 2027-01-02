import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api, type Person } from '../api.ts'
import type { AlsoMade } from '../make-on.ts'
import { Face } from './Face.tsx'
import { Failed, Unloaded } from './Notice.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { ToCampaign } from './To.tsx'

interface Group {
  name: string
  people: (Person & { gm?: boolean })[]
  again: { id: string; name: string } | null
}

/**
 * On a concluded campaign's Overview, for its GM: a new campaign with the same settings, and an
 * invite to each of the others in it they pick. Once there is one, the way to it.
 */
export function PlayAgain({ id }: { id: string }) {
  const path = `/api/v1/campaigns/${encodeURIComponent(id)}/again`
  const client = useQueryClient()
  const group = useQuery({
    queryKey: ['play-again', id],
    queryFn: () => api<Group>(path),
    // Not found for its circle's GM, who wasn't this group's.
    retry: false
  })
  const make = useMutation({
    mutationFn: (body: { name: string; people: string[] }) =>
      api<{ id: string; also?: AlsoMade }>(path, { method: 'POST', body }),
    onSuccess: () => client.invalidateQueries()
  })
  const [typed, setTyped] = useState<string>()
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const { data } = group
  if (!data) {
    const notTheirs = group.error instanceof ApiError && group.error.status === 404
    return notTheirs ? null : <Unloaded what="Its group" query={group} />
  }
  const { people, again } = data
  const name = typed ?? data.name
  const invited = people.filter(person => !left.has(person.id))
  const also = make.data?.also
  return (
    <section className="panel" id="again">
      <div className="panel-head label">
        <h2>Play again with this group</h2>
      </div>
      {again ? (
        <div className="panel-body stack gap-12">
          <p role="status">
            You made <ToCampaign id={again.id}>{again.name}</ToCampaign>. Its Party tab shows who
            hasn’t joined yet.
          </p>
          {also && 'refusal' in also ? <p className="muted">{also.refusal}</p> : null}
        </div>
      ) : (
        <form
          className="panel-body stack gap-12"
          onSubmit={event => {
            event.preventDefault()
            make.mutate({ name: name.trim(), people: invited.map(person => person.id) })
          }}
        >
          <div className="field">
            <label htmlFor="again-name">Name</label>
            <input
              id="again-name"
              value={name}
              maxLength={100}
              required
              autoComplete="off"
              onChange={event => setTyped(event.target.value)}
            />
          </div>
          {people.length ? (
            <fieldset>
              <legend>Invite</legend>
              <div className="row">
                {people.map(person => (
                  <label key={person.id} className="check">
                    <input
                      type="checkbox"
                      checked={!left.has(person.id)}
                      onChange={({ target: { checked } }) =>
                        setLeft(was => {
                          const now = new Set(was)
                          if (checked) now.delete(person.id)
                          else now.add(person.id)
                          return now
                        })
                      }
                    />
                    <Face person={person} />
                    {person.name}
                    {person.gm ? <span className="muted">GM</span> : null}
                  </label>
                ))}
              </div>
            </fieldset>
          ) : null}
          <p className="muted">
            It keeps this campaign’s settings, but not its regular day. Lines and veils are asked
            for again.
          </p>
          {make.error ? <Failed>{make.error.message}</Failed> : null}
          <div className="row">
            <SubmitButton sending={make.isPending} disabled={name.trim() === ''}>
              {invited.length === 0
                ? 'Make campaign'
                : `Make it and invite ${invited.length === 1 ? '1 person' : `${invited.length} people`}`}
            </SubmitButton>
          </div>
        </form>
      )}
    </section>
  )
}
