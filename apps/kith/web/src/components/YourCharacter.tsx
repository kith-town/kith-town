import { useState } from 'react'
import { Button } from '@kithtown/ui/react/button'
import {
  HAND_OFF_SITES,
  HAND_OFF_SITE_NAMES,
  siteOfCampaignLink,
  throughHandOff
} from '../../../src/hand-off-sites.ts'
import { type TableLink, useCharacter } from '../api.ts'
import type { Seat } from '../api.ts'
import { useMissing } from '../missing.tsx'
import { SubmitButton } from './SubmitButton.tsx'
import { SendButton } from './SendButton.tsx'
import { useOpening } from '../opening.ts'
import { Failed } from './Notice.tsx'

/**
 * A player's own character: a name and a link to their sheet. Shut
 * until they open it, so the roster stays a roster. One from the game site the campaign is linked
 * to is changed there. Once the campaign is `over`, who played whom is written on its roster, and
 * is changed here.
 */
export function YourCharacter({
  slug,
  seat,
  links,
  over
}: {
  slug: string
  seat: Seat
  links: TableLink[]
  over: boolean
}) {
  const save = useCharacter(slug)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(seat.character ?? '')
  const [sheetUrl, setSheetUrl] = useState(seat.sheetUrl ?? '')
  const [saved, setSaved] = useState(false)
  const { opener, opened } = useOpening(open)
  const needs = useMissing({ 'character-name': !name.trim() && 'Give it a name.' })

  const takeOff = (
    <SendButton
      sending={save.isPending}
      onClick={() => {
        setSaved(false)
        save.mutate({ name: null, sheetUrl: '' })
      }}
    >
      Take character off this campaign
    </SendButton>
  )

  const { characterSite } = seat
  if (seat.characterAway)
    return (
      <div className="panel-body">
        <p className="muted">
          Couldn’t load your character from {seat.characterAway}. Try again in a few minutes.
        </p>
      </div>
    )
  const link = links.find(({ url }) => siteOfCampaignLink(url) === characterSite)
  // A signup may not see the campaign's links, and is only ever from a site linked now.
  if (!over && seat.character && characterSite && (link || seat.signup)) {
    const site = HAND_OFF_SITE_NAMES[characterSite]
    const there = link?.url ?? seat.sheetUrl ?? HAND_OFF_SITES[characterSite]
    return (
      <div className="panel-body">
        <p className="muted">
          Your character comes from {site}.{' '}
          <a href={there && throughHandOff(there)} target="_blank" rel="noopener noreferrer">
            Change character there
          </a>
        </p>
      </div>
    )
  }

  if (!open) {
    return (
      <div className="panel-body character-ask">
        {saved ? <p className="notice">Saved. Your character’s on the roster.</p> : null}
        {save.error ? <Failed>{save.error.message}</Failed> : null}
        <div className="row">
          <Button
            ref={opener()}
            onClick={() => {
              setName(seat.character ?? '')
              setSheetUrl(seat.sheetUrl ?? '')
              setSaved(false)
              needs.reset()
              setOpen(true)
            }}
          >
            {seat.character ? 'Edit your character' : 'Add your character'}
          </Button>
          {over && seat.character ? takeOff : null}
        </div>
      </div>
    )
  }

  return (
    <form
      ref={opened}
      className="panel-body character-form"
      onSubmit={e => {
        e.preventDefault()
        if (!needs.ready()) return
        save.mutate(
          { name: name.trim(), sheetUrl: sheetUrl.trim() },
          {
            onSuccess: () => {
              setOpen(false)
              setSaved(true)
            }
          }
        )
      }}
    >
      <h3 className="label">Your character</h3>
      <div className="field">
        <label htmlFor="character-name">Name</label>
        <input
          id="character-name"
          value={name}
          maxLength={80}
          {...needs.mark('character-name')}
          autoComplete="off"
          onChange={e => setName(e.target.value)}
        />
        {needs.say('character-name')}
      </div>
      <div className="field">
        <label htmlFor="character-sheet">Link to your character sheet (optional)</label>
        <input
          id="character-sheet"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={sheetUrl}
          maxLength={500}
          autoComplete="off"
          onChange={e => setSheetUrl(e.target.value)}
        />
      </div>
      {save.error ? <Failed>{save.error.message}</Failed> : null}
      <div className="row">
        <SubmitButton variant="primary" sending={save.isPending}>
          Save character
        </SubmitButton>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  )
}
