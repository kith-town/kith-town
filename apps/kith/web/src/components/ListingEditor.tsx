import { useState, type FormEvent } from 'react'
import { useListingEdit, type Listing, type Visibility } from '../api.ts'
import { SubmitButton } from './SubmitButton.tsx'

/**
 * What organisers see at the foot of a game's page. A campaign's words are kept
 * in the words table (docs/CMS.md) and written in the dashboard's Page
 * tab, so this sets only who may see it.
 */
export function ListingEditor({ listing }: { listing: Listing }) {
  return <VisibilityEditor listing={listing} />
}

function VisibilityEditor({ listing }: { listing: Listing }) {
  const edit = useListingEdit(listing)
  const [visibility, setVisibility] = useState<Visibility>(listing.visibility)
  return (
    <form
      className="panel"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        edit.mutate({ visibility })
      }}
    >
      <div className="panel-head label">
        <span>For GMs</span>
        <span>{edit.isSuccess ? 'Saved' : ''}</span>
      </div>
      <div className="panel-body">
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="field">
            <label htmlFor="le-visibility">Who can see it</label>
            <select
              id="le-visibility"
              value={visibility}
              onChange={e => setVisibility(e.target.value as Visibility)}
            >
              <option value="public">Anyone (shown on the games hub)</option>
              <option value="members">The people on it</option>
              <option value="organisers">Only the circle’s GM</option>
            </select>
          </div>
          <SubmitButton variant="primary" disabled={edit.isPending}>
            Save
          </SubmitButton>
        </div>
        {edit.error ? <p className="notice error">{edit.error.message}</p> : null}
      </div>
    </form>
  )
}
