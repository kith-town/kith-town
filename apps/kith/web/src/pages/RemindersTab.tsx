import { useState, type FormEvent } from 'react'
import { useParams } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { useCampaignEdit, useCampaignPlan, type CampaignPlan } from '../api.ts'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { SubmitButton } from '../components/SubmitButton.tsx'
import { hourLabel } from '../format.ts'
import { zoneName } from '../zone.ts'
import { SendButton } from '../components/SendButton.tsx'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

/**
 * A table's Reminders tab: when its day-of reminder goes, whether its players
 * are DMed too, and its public calendar feed.
 */
export function RemindersTab() {
  const { id } = useParams({ from: '/shell/dashboard/campaign/tables/$id/reminders' })
  const plan = useCampaignPlan(id)
  return (
    <>
      {plan.isError ? (
        <div className="notice error">
          <p>{plan.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {plan.data ? (
        <>
          <RemindersForm key={id} plan={plan.data} />
          <Feed plan={plan.data} />
        </>
      ) : null}
    </>
  )
}

interface Draft {
  /** "" for the circle's hour. */
  hour: string
  playerDms: boolean
}

const draftOf = (p: CampaignPlan): Draft => ({
  hour: p.dayOfHour === null ? '' : String(p.dayOfHour),
  playerDms: p.playerDms
})

function RemindersForm({ plan }: { plan: CampaignPlan }) {
  const edit = useCampaignEdit(plan.id)
  const [base, setBase] = useState<Draft>(() => draftOf(plan))
  const [draft, setDraft] = useState<Draft>(base)
  const [saved, setSaved] = useState(false)
  const dirty = draft.hour !== base.hour || draft.playerDms !== base.playerDms

  const save = (event: FormEvent) => {
    event.preventDefault()
    edit.mutate(
      {
        ...(draft.hour !== base.hour
          ? { dayOfHour: draft.hour === '' ? null : Number(draft.hour) }
          : {}),
        ...(draft.playerDms !== base.playerDms ? { playerDms: draft.playerDms } : {})
      },
      {
        onSuccess: now => {
          const fresh = draftOf(now)
          setBase(fresh)
          setDraft(fresh)
          setSaved(true)
        }
      }
    )
  }
  const set = (next: Partial<Draft>) => {
    setSaved(false)
    setDraft(d => ({ ...d, ...next }))
  }

  return (
    <form className="panel" onSubmit={save}>
      <div className="panel-head label">
        <h2>Reminders</h2>
        <span role="status">{saved ? 'Saved.' : dirty ? 'Not saved yet' : ''}</span>
      </div>
      <div className="panel-body stack" style={{ gap: 16 }}>
        <div className="field" style={{ maxWidth: 260 }}>
          <label htmlFor="rm-hour">
            Day-of reminder, its own time ({zoneName(plan.timezone ?? plan.circleTimezone)})
          </label>
          <select id="rm-hour" value={draft.hour} onChange={e => set({ hour: e.target.value })}>
            <option value="">The circle’s hour ({hourLabel(plan.circleDayOfHour)})</option>
            {HOURS.map(hour => (
              <option key={hour} value={String(hour)}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={draft.playerDms}
            onChange={e => set({ playerDms: e.target.checked })}
          />{' '}
          Have the Discord bot DM its players the day-of reminder, a date poll and each recap, as
          well as posting them
        </label>
        <p className="muted" style={{ fontSize: 13 }}>
          Only for a campaign on Discord. Reminders and date polls are in everybody’s Inbox either
          way, and in an email if they turned that on. A player who turned bot DMs off gets none,
          and a test campaign never DMs anyone.
        </p>
        {edit.error ? <p className="notice error">{edit.error.message}</p> : null}
        <div className="row">
          <SubmitButton variant="primary" sending={edit.isPending} disabled={!dirty}>
            Save
          </SubmitButton>
          {dirty ? (
            <SendButton onClick={() => setDraft(base)} sending={edit.isPending}>
              Undo changes
            </SendButton>
          ) : null}
        </div>
      </div>
    </form>
  )
}

function Feed({ plan }: { plan: CampaignPlan }) {
  const [copied, setCopied] = useState(false)
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard: the address is in the box beside the button, selectable.
    }
  }
  return (
    <section className="panel">
      <h2 className="panel-head label">Calendar feed</h2>
      <div className="panel-body stack" style={{ gap: 8 }}>
        {plan.publicFeed ? (
          <>
            <div className="row">
              <input
                className="feed-url"
                readOnly
                value={plan.publicFeed}
                aria-label="Its public calendar feed"
                onFocus={e => e.currentTarget.select()}
              />
              <Button className="copy" onClick={() => void copy(plan.publicFeed ?? '')}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              Anyone with this address sees its sessions, without where they meet. Its players also
              have it among their own feeds on Account.
            </p>
          </>
        ) : (
          <p className="muted">
            Only a public campaign that isn’t a test has a public feed. Its players have it among
            their own feeds on Account.
          </p>
        )}
      </div>
    </section>
  )
}
