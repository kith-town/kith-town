import { useState, type FormEvent } from 'react'
import {
  useListing,
  useListingEdit,
  type CampaignPlan,
  type Listing,
  type Visibility
} from '../api.ts'
import { SubmitButton } from './SubmitButton.tsx'
import { Failed } from './Notice.tsx'

/** Who can see a campaign's page, on its Settings tab: anyone, before strangers can ask to join. */
export function WhoCanSee({ plan }: { plan: CampaignPlan }) {
  const listing = useListing('campaign', plan.id).data?.listing
  // Keyed by what is saved, so a change made elsewhere resets the box.
  return listing ? (
    <Editor key={listing.visibility} listing={listing} runsCircle={plan.runsCircle} />
  ) : null
}

function Editor({ listing, runsCircle }: { listing: Listing; runsCircle: boolean }) {
  const edit = useListingEdit(listing)
  const [visibility, setVisibility] = useState<Visibility>(listing.visibility)
  return (
    <form
      className="panel"
      id="who-can-see-it"
      onSubmit={(event: FormEvent) => {
        event.preventDefault()
        edit.mutate({ visibility })
      }}
    >
      <h2 className="panel-head label">
        <label htmlFor="cs-visibility">Who can see it</label>
      </h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        <div className="row">
          <select
            id="cs-visibility"
            value={visibility}
            onChange={e => setVisibility(e.target.value as Visibility)}
          >
            <option value="public">Anyone (it’s listed with the other campaigns)</option>
            <option value="members">The people in it</option>
            {/* It would hide the page from a GM who doesn't run the circle, so it isn't theirs to pick. */}
            {runsCircle || listing.visibility === 'organisers' ? (
              <option value="organisers">Only the circle’s GM</option>
            ) : null}
          </select>
          <SubmitButton sending={edit.isPending} disabled={visibility === listing.visibility}>
            Save
          </SubmitButton>
        </div>
        {edit.error ? <Failed>{edit.error.message}</Failed> : null}
        <p className="muted" style={{ fontSize: 13 }}>
          People can only ask to join a campaign they can see. Your invite link works either way.
        </p>
      </div>
    </form>
  )
}
