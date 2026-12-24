import { shownZone } from '../zone.ts'
import { useIsMutating, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, Outlet, useParams, useRouterState } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { CampaignCard } from '@kithtown/ui/kith/react/campaign-card'
import {
  ApiError,
  uploadMedia,
  useCampaignPlan,
  useGameWords,
  useGameWordsEdit,
  useMyTables,
  type GameWords
} from '../api.ts'
import { CampaignConductForm } from '../components/ConductForm.tsx'
import { StillHere } from '../components/StillHere.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { Markdown } from '../markdown.tsx'
import { STATE } from '../components/Lifecycle.tsx'
import { LinkRow } from '../components/LinkRow.tsx'
import { NextSession } from '../components/NextSession.tsx'
import { SplitBlank, SplitPage } from '../components/SplitPage.tsx'
import { useSessionPlan } from '../session.ts'
import { dayAndTime } from '../format.ts'
import { useDirectoryCampaign } from '../directory.ts'
import { WhoCanSee } from '../components/WhoCanSee.tsx'
import { useDraftKey, useKeptEdit } from '../kept-edit.ts'
import { GhostMain, GhostName, Ghosts, Named, SideParts } from '../components/Ghosts.tsx'
import { useHeldWhile } from '@kithtown/ui/react/held'
import { useTogetherInside } from '../together.ts'
import { usePageTitle } from '../title.ts'
import { SendButton } from '../components/SendButton.tsx'
import { Failed, Unloaded } from '../components/Notice.tsx'

/**
 * One table you run, in the dashboard. Its tabs are what you can change about
 * it; its Page tab is what its page says (tagline, pitch, the game
 * it plays, its art and sound). These are the table's own words, never the
 * site's: whoever runs it writes them here.
 */
export function TablePage() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/page' })
  const words = useGameWords(id)
  const plan = useCampaignPlan(id)
  const kept = useDraftKey('words', id)

  return (
    <>
      <Unloaded what="This campaign’s page" query={words} />
      {/* Keyed by the table, so moving to another one starts its form afresh. */}
      {words.data ? <WordsForm key={kept} id={id} kept={kept} words={words.data} /> : null}
      {plan.data ? <WhoCanSee key={`seen-${id}`} plan={plan.data} /> : null}
      <CampaignConductForm key={`conduct-${id}`} id={id} />
      <Embed id={id} />
    </>
  )
}

/**
 * A table's head and its tabs, around whichever tab is open: the layout every
 * campaign page in the Kith Framework family shares (`SplitPage`), what is next
 * and who is coming beside every tab. The table opens on Sessions, which Kith.town keeps for every site.
 * It is the route its tabs share, so changing tab changes only what is under
 * them: the keyboard's place, the tab row's and the page's all hold.
 */
export function TableFrame() {
  const { id = '' } = useParams({ strict: false })
  const tables = useMyTables()
  const table = tables.data?.find(t => t.id === id)
  // Whoever has had it here runs it: a list that later comes back without it never takes their page, or what they typed, away.
  const ran = useRef<string>(undefined)
  useEffect(() => {
    if (table) ran.current = table.id
  }, [table])
  // The list may be minutes old, so a table missing from it is asked for itself: a player given their
  // GM's address goes to the campaign's own page, with nothing of what they can't do shown on the way.
  const missing = tables.isSuccess && !table && ran.current !== id
  const plan = useCampaignPlan(id, missing)
  const client = useQueryClient()
  const stale = missing && plan.isSuccess
  useEffect(() => {
    if (stale) void client.invalidateQueries({ queryKey: ['my-tables'] })
  }, [stale, client])
  const name = table?.name ?? plan.data?.name
  usePageTitle(name)
  // Its tabs stand; what is under them comes in at once, tab by tab.
  const together = useTogetherInside()
  if (missing && plan.error instanceof ApiError && plan.error.status === 404)
    return <Navigate to="/games/$slug" params={{ slug: id }} replace />
  if (missing && !plan.data)
    return plan.errorUpdateCount > 0 ? (
      <SplitPage name="Kith.town couldn’t load this campaign">
        <div className="stack halves-main">
          <Unloaded what="This campaign" query={plan} />
        </div>
      </SplitPage>
    ) : (
      <SplitBlank beside />
    )
  return (
    <SplitPage
      over={<CampaignsBack />}
      // A bar until its name arrives: another name first would be redrawn.
      name={
        tables.isPending && !name ? (
          <GhostName of={`name:${id}`} />
        ) : (
          <Named of={`name:${id}`}>{name ?? 'A campaign'}</Named>
        )
      }
      sideLabel="The campaign"
      side={<TableSide id={id} />}
      actions={<OpenItsPage id={id} />}
      tabs={<CampaignTabs id={id} />}
    >
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />
        <Outlet />
      </div>
    </SplitPage>
  )
}

/** A campaign's tabs, the same for each, so they stand before anything is known of it. */
function CampaignTabs({ id }: { id: string }) {
  // The router's own matches, not the path: Sessions is current on the table's front and on any session's page.
  const onSessions = useRouterState({
    select: state =>
      state.matches.some(
        m =>
          m.routeId === '/shell/dashboard/campaign/tables/$id' ||
          m.routeId === '/shell/dashboard/campaign/tables/$id/sessions/$sessionId'
      )
  })
  return (
    <LinkRow aria-label="Campaign" className="table-tabs">
      {/* Sessions is the table's front: what is next and what you can do about it. A session's own page is under it. */}
      {/* Exact: the router counts this link as open on every tab below it otherwise. */}
      <Link
        to="/tables/$id"
        params={{ id }}
        resetScroll={false}
        activeOptions={{ exact: true }}
        {...(onSessions ? { 'aria-current': 'page' as const } : {})}
      >
        Sessions
      </Link>
      {/* Party, as every campaign page in the family names its people: who is seated, as GM or player. */}
      <Link
        to="/tables/$id/roster"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Party
      </Link>
      <Link
        to="/tables/$id/record"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Record
      </Link>
      <Link
        to="/tables/$id/surveys"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Surveys
      </Link>
      <Link
        to="/tables/$id/reminders"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Reminders
      </Link>
      <Link
        to="/tables/$id/page"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Page
      </Link>
      <Link
        to="/tables/$id/campaign"
        params={{ id }}
        resetScroll={false}
        activeProps={{ 'aria-current': 'page' }}
      >
        Settings
      </Link>
    </LinkRow>
  )
}

/** A campaign you run before anything is known of it: its tabs, and the room for the rest. */
export function CampaignBlank({ id }: { id: string }) {
  return (
    <SplitPage
      over={<CampaignsBack />}
      name={<GhostName of={`name:${id}`} />}
      sideLabel="The campaign"
      side={<SideParts of={`campaign:${id}`} waiting />}
      actions={<OpenItsPage id={id} />}
      tabs={<CampaignTabs id={id} />}
    >
      <GhostMain />
    </SplitPage>
  )
}

const OpenItsPage = ({ id }: { id: string }) => (
  <Link to="/games/$slug" params={{ slug: id }} className="btn">
    Open its page
  </Link>
)

const CampaignsBack = () => (
  <Link to="/tables" className="halves-back">
    Campaigns you run
  </Link>
)

/** What a campaign is and when it next plays, beside every one of its tabs. */
function TableSide({ id }: { id: string }) {
  const read = useCampaignPlan(id)
  const plan = read.data
  const first = plan?.upcoming[0]
  const session = useSessionPlan(first?.sessionId)
  const next = session.data
  // Whole at once, since a phone has the tabs and the page under it.
  const held = useHeldWhile(read.isLoading || session.isLoading)
  if (held['data-waiting'] === 'held') return <SideParts of={`campaign:${id}`} waiting />
  if (!plan) return null
  return (
    <SideParts of={`campaign:${id}`} waiting={false}>
      <p className="side-line">{[STATE[plan.state], plan.gameName].filter(Boolean).join(', ')}</p>
      {next ? (
        <NextSession plan={next} />
      ) : (
        <section className="side-box">
          <h2>Next session</h2>
          {/* Its answers are slow, or didn't come: when it is still stands. */}
          {first ? (
            <p className="when">{dayAndTime(first.startsAt)}</p>
          ) : (
            <p className="muted">Nothing on the calendar.</p>
          )}
        </section>
      )}
    </SideParts>
  )
}

type Draft = Record<keyof GameWords, string>
const draftOf = (w: GameWords): Draft => ({
  tagline: w.tagline ?? '',
  system: w.system ?? '',
  pitch: w.pitch ?? '',
  heroUrl: w.heroUrl ?? '',
  logoUrl: w.logoUrl ?? '',
  soundUrl: w.soundUrl ?? ''
})

function WordsForm({ id, kept, words }: { id: string; kept: string; words: GameWords }) {
  const edit = useGameWordsEdit(id)
  // Saved from this form or from one left since: nothing is undone or saved over meanwhile.
  const busy = useIsMutating({ mutationKey: ['game-words', id] }) > 0
  const form = useKeptEdit<Draft>(kept, draftOf(words))
  const { draft, setDraft, base: saved0 } = form
  const [saved, setSaved] = useState(false)
  const changed = (Object.keys(draft) as (keyof Draft)[]).filter(k => draft[k] !== saved0[k])
  const set = (key: keyof Draft) => (value: string) => {
    setSaved(false)
    setDraft(d => ({ ...d, [key]: value }))
  }
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 6_000)
    return () => clearTimeout(timer)
  }, [saved])

  const save = (event: FormEvent) => {
    event.preventDefault()
    // Only what changed, so a field somebody else just saved isn't written back.
    const patch = Object.fromEntries(changed.map(k => [k, draft[k]])) as Partial<GameWords>
    form.sent(edit.mutateAsync(patch, { onSuccess: () => setSaved(true) }).then(draftOf))
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <h2>What its page says</h2>
        <span role="status">{saved ? 'Saved.' : changed.length ? 'Not saved yet' : ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
        <StillHere left={form.left} busy={busy} />
        <div className="row">
          <div className="field">
            <label htmlFor="tw-tagline">Tagline</label>
            <input
              id="tw-tagline"
              value={draft.tagline}
              maxLength={140}
              onChange={e => set('tagline')(e.target.value)}
            />
          </div>
          <div className="field" style={{ flex: '0 1 220px' }}>
            <label htmlFor="tw-system">The game it plays</label>
            <input
              id="tw-system"
              value={draft.system}
              maxLength={80}
              onChange={e => set('system')(e.target.value)}
            />
          </div>
        </div>
        <div className="pitch-row">
          <div className="field">
            <label htmlFor="tw-pitch">The pitch (Markdown)</label>
            <textarea
              id="tw-pitch"
              value={draft.pitch}
              maxLength={8000}
              rows={10}
              onChange={e => set('pitch')(e.target.value)}
            />
          </div>
          <div className="field pitch-shown">
            <span className="label">As its page shows it</span>
            <div className="pitch-preview">
              {draft.pitch.trim() ? (
                <Markdown source={draft.pitch} />
              ) : (
                <p className="muted">Your pitch shows here.</p>
              )}
            </div>
          </div>
        </div>
        <MediaField
          id={id}
          field="heroUrl"
          label="Its image"
          accept="image/*"
          value={draft.heroUrl}
          onChange={set('heroUrl')}
        />
        <MediaField
          id={id}
          field="logoUrl"
          label="Its crest, beside its name"
          accept="image/*"
          value={draft.logoUrl}
          onChange={set('logoUrl')}
        />
        <MediaField
          id={id}
          field="soundUrl"
          label="What its page plays: a file, or a SoundCloud or YouTube link"
          accept="audio/*"
          value={draft.soundUrl}
          onChange={set('soundUrl')}
        />
        {edit.error ? <Failed>{edit.error.message}</Failed> : null}
        <div className="row">
          <SubmitButton variant="primary" sending={busy} disabled={changed.length === 0}>
            Save
          </SubmitButton>
          {changed.length ? (
            <SendButton onClick={() => setDraft(saved0)} sending={busy}>
              Undo changes
            </SendButton>
          ) : null}
        </div>
      </div>
    </form>
  )
}

/** A file kept on Kith, or a link: type one, or upload a file and its address fills in. */
function MediaField({
  id,
  field,
  label,
  accept,
  value,
  onChange
}: {
  id: string
  field: string
  label: string
  accept: string
  value: string
  onChange: (value: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const image = accept.startsWith('image/') && value.trim()
  return (
    <div className="field">
      <label htmlFor={`tw-${field}`}>{label}</label>
      <div className="row" style={{ alignItems: 'center' }}>
        <input
          id={`tw-${field}`}
          value={value}
          placeholder="https://… or upload a file"
          style={{ flex: '1 1 260px' }}
          onChange={e => onChange(e.target.value)}
        />
        <label className="btn" aria-busy={busy}>
          {busy ? 'Uploading…' : 'Upload'}
          <input
            type="file"
            accept={accept}
            className="visually-hidden"
            disabled={busy}
            onChange={async e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              setBusy(true)
              setError(null)
              try {
                onChange(await uploadMedia(id, file))
              } catch (err) {
                setError(err instanceof Error ? err.message : 'That upload didn’t work.')
              } finally {
                setBusy(false)
              }
            }}
          />
        </label>
        <Button disabled={!value} onClick={() => onChange('')}>
          Remove
        </Button>
      </div>
      {image ? <img className="media-preview" src={value} alt="" /> : null}
      {error ? <Failed>{error}</Failed> : null}
    </div>
  )
}

/**
 * The campaign's card, as kith.town's front page shows it and as anybody
 * may put it on their own site, with the code to do that. Only a campaign Kith
 * shows the world (public, running or signing up) has one.
 */
function Embed({ id }: { id: string }) {
  const card = useDirectoryCampaign(id)
  const [copied, setCopied] = useState(false)
  // Made private since it was read: the card kept from before no longer opens anywhere.
  const none = card.error instanceof ApiError && card.error.status === 404
  const campaign = none ? undefined : card.data?.campaign
  const code = campaign
    ? `<iframe src="${location.origin}/embed/${encodeURIComponent(id)}" title="${attribute(campaign.name)} on Kith.town" width="320" height="300" style="border:0"></iframe>`
    : ''
  return (
    <section className="panel">
      <h2 className="panel-head label">Its card</h2>
      <div className="panel-body stack" style={{ gap: 14 }}>
        {campaign ? (
          <>
            <p className="muted">
              Paste this anywhere that takes HTML and the card shows up there, linking back here.
            </p>
            <div className="row" style={{ alignItems: 'flex-start', gap: 20 }}>
              <CampaignCard
                campaign={campaign}
                timeZone={shownZone()}
                style={{ width: 'min(300px, 100%)', flex: 'none' }}
              />
              <div className="stack" style={{ flex: '1 1 260px', gap: 10 }}>
                <textarea
                  readOnly
                  rows={5}
                  value={code}
                  aria-label="Embed code"
                  className="embed-code"
                />
                <div className="row">
                  <Button
                    onClick={() => {
                      // A browser that refuses the clipboard still has the code selected above to copy by hand.
                      navigator.clipboard.writeText(code).then(
                        () => setCopied(true),
                        () => setCopied(false)
                      )
                    }}
                  >
                    Copy embed code
                  </Button>
                  {copied ? (
                    <span className="muted" role="status">
                      Copied.
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
          </>
        ) : card.isPending && card.errorUpdateCount === 0 ? null : none ? (
          <p className="muted">
            Only a public campaign that’s running or signing up gets a card. Choose “Anyone” under
            Who can see it, above, and it shows up here.
          </p>
        ) : (
          <Unloaded what="Its card" query={card} />
        )}
      </div>
    </section>
  )
}

/** Text made safe for a double-quoted HTML attribute. */
function attribute(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}
