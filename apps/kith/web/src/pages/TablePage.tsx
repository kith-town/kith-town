import { shownZone } from '../zone.ts'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, Outlet, useParams, useRouterState } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Campaign } from '@kithtown/ui/kith/react/campaign'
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
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { Markdown } from '../markdown.tsx'
import { LinkRow } from '../components/LinkRow.tsx'
import { useDirectoryCampaign } from '../directory.ts'
import { WhoCanSee } from '../components/WhoCanSee.tsx'
import { usePageTitle } from '../title.ts'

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

  return (
    <>
      {words.isError ? (
        <div className="notice error">
          <p>{words.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {/* Keyed by the table, so moving to another one starts its form afresh. */}
      {words.data ? <WordsForm key={id} id={id} words={words.data} /> : null}
      {plan.data ? <WhoCanSee key={`seen-${id}`} plan={plan.data} /> : null}
      <CampaignConductForm key={`conduct-${id}`} id={id} />
      <Embed id={id} />
    </>
  )
}

/**
 * A table's head and its tabs, around whichever tab is open: the layout every
 * campaign page in the Kith Framework family shares (`<st-campaign>`), in the
 * dashboard's own look. The tabs have a line of their own under the table's
 * name, so a name of any length never moves them; the table opens on Sessions, which Kith.town keeps for every site.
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
  // The router's own matches, not the path: Sessions is current on the table's front and on any session's page.
  const onSessions = useRouterState({
    select: state =>
      state.matches.some(
        m =>
          m.routeId === '/shell/dashboard/campaign/tables/$id' ||
          m.routeId === '/shell/dashboard/campaign/tables/$id/sessions/$sessionId'
      )
  })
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
  if (missing && plan.error instanceof ApiError && plan.error.status === 404)
    return <Navigate to="/games/$slug" params={{ slug: id }} replace />
  if (missing && !plan.data)
    return (
      <main className="page dash-page" aria-busy={plan.isPending}>
        {plan.error ? (
          <>
            <h1>Kith.town couldn’t load this campaign</h1>
            <p className="notice error">{plan.error.message}</p>
            <div className="row">
              <Button variant="primary" onClick={() => void plan.refetch()}>
                Try again
              </Button>
            </div>
          </>
        ) : null}
      </main>
    )
  return (
    <main className="page dash-page">
      <Campaign className="kith-campaign" railLabel="The table">
        <div slot="head" className="kith-campaign-head">
          <div className="stack" style={{ gap: 4 }}>
            <Link to="/tables" className="muted" style={{ fontSize: 13 }}>
              Campaigns you run
            </Link>
            {/* Blank until its name arrives: another name first would be redrawn. */}
            <h1>{name ?? (tables.isPending ? '\u00a0' : 'A campaign')}</h1>
          </div>
          <Link to="/games/$slug" params={{ slug: id }} className="btn">
            Open its page
          </Link>
        </div>
        <LinkRow slot="tabs" aria-label="Campaign" className="table-tabs">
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
        <div className="stack kith-campaign-main">
          <Outlet />
        </div>
      </Campaign>
    </main>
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

function WordsForm({ id, words }: { id: string; words: GameWords }) {
  const edit = useGameWordsEdit(id)
  const [draft, setDraft] = useState<Draft>(() => draftOf(words))
  // What the draft was made from: a refetch of the words while it is open must
  // not make somebody else's save read as this person's edit.
  const [saved0, setSaved0] = useState<Draft>(() => draftOf(words))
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
    edit.mutate(patch, {
      onSuccess: now => {
        const fresh = draftOf(now)
        // Only the fields this save sent, and only where they still read as sent:
        // anything typed while it was on its way stays.
        const sent = Object.keys(patch) as (keyof Draft)[]
        setDraft(d => ({
          ...d,
          ...Object.fromEntries(sent.filter(k => d[k] === patch[k]).map(k => [k, fresh[k]]))
        }))
        setSaved0(b => ({ ...b, ...Object.fromEntries(sent.map(k => [k, fresh[k]])) }))
        setSaved(true)
      }
    })
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <span>What its page says</span>
        <span role="status">{saved ? 'Saved.' : changed.length ? 'Not saved yet' : ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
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
        {edit.error ? <p className="notice error">{edit.error.message}</p> : null}
        <div className="row">
          <SubmitButton variant="primary" disabled={edit.isPending || changed.length === 0}>
            Save
          </SubmitButton>
          {changed.length ? (
            <Button onClick={() => setDraft(saved0)} disabled={edit.isPending}>
              Undo changes
            </Button>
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
      {error ? <p className="notice error">{error}</p> : null}
    </div>
  )
}

/**
 * The campaign's card, as kith.town's front page drifts it by and as anybody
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
      <div className="panel-head label">Its card</div>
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
        ) : card.isPending ? null : none ? (
          <p className="muted">
            Only a public campaign that’s running or signing up gets a card. Choose “Anyone” under
            Who can see it, above, and it shows up here.
          </p>
        ) : (
          <div className="notice error">
            <p>{card.error?.message ?? 'Kith.town couldn’t load its card.'}</p>
            <GetJarvis />
          </div>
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
