import { useState, type FormEvent } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { useCampaignEdit, type CampaignPlan } from '../api.ts'
import { SaveRow } from './SaveRow.tsx'
import { useJustNow } from '../said.ts'
import { hourLabel } from '../format.ts'
import { zoneName } from '../zone.ts'

const HOURS = Array.from({ length: 24 }, (_, hour) => hour)

interface Draft {
  /** "" for the circle's hour. */
  hour: string
  playerDms: boolean
  autoResolvePolls: boolean
}

const draftOf = (p: CampaignPlan): Draft => ({
  hour: p.dayOfHour === null ? '' : String(p.dayOfHour),
  playerDms: p.playerDms,
  autoResolvePolls: p.autoResolvePolls
})

/** When a campaign's day-of reminder goes, and whether its players are DMed too. */
export function RemindersForm({ plan }: { plan: CampaignPlan }) {
  const edit = useCampaignEdit(plan.id)
  const [base, setBase] = useState<Draft>(() => draftOf(plan))
  const [draft, setDraft] = useState<Draft>(base)
  const [saved, setSaved] = useJustNow()
  const changed = [
    ...(draft.hour !== base.hour ? ['Day-of reminder'] : []),
    ...(draft.playerDms !== base.playerDms ? ['Bot DMs'] : []),
    ...(draft.autoResolvePolls !== base.autoResolvePolls ? ['How date polls settle'] : [])
  ]

  const save = (event: FormEvent) => {
    event.preventDefault()
    edit.mutate(
      {
        ...(draft.hour !== base.hour
          ? { dayOfHour: draft.hour === '' ? null : Number(draft.hour) }
          : {}),
        ...(draft.playerDms !== base.playerDms ? { playerDms: draft.playerDms } : {}),
        ...(draft.autoResolvePolls !== base.autoResolvePolls
          ? { autoResolvePolls: draft.autoResolvePolls }
          : {})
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
        <h2>Reminders and polls</h2>
      </div>
      <div className="panel-body stack gap-16">
        <div className="field" style={{ maxWidth: 320 }}>
          <label htmlFor="rm-hour">Day-of reminder</label>
          <select
            id="rm-hour"
            value={draft.hour}
            aria-describedby="rm-hour-hint"
            onChange={e => set({ hour: e.target.value })}
          >
            <option value="">The circle’s hour ({hourLabel(plan.circleDayOfHour)})</option>
            {HOURS.map(hour => (
              <option key={hour} value={String(hour)}>
                {hourLabel(hour)}
              </option>
            ))}
          </select>
          <p className="hint" id="rm-hour-hint">
            On the campaign’s clock, {zoneName(plan.timezone ?? plan.circleTimezone)}.
          </p>
        </div>
        <div>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.playerDms}
              aria-describedby="rm-dms-hint"
              onChange={e => set({ playerDms: e.target.checked })}
            />{' '}
            Have the Discord bot DM its players too
          </label>
          <p className="hint" id="rm-dms-hint">
            The day-of reminder, date polls and recaps, for a campaign on Discord. Everybody has
            them in their Inbox either way, and in an email if they turned that on. A player who
            asked for bot DMs gets them without this, one who turned them off gets none, and a test
            campaign never DMs anyone.
          </p>
        </div>
        <div>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.autoResolvePolls}
              aria-describedby="rm-polls-hint"
              onChange={e => set({ autoResolvePolls: e.target.checked })}
            />{' '}
            Settle date polls on their own
          </label>
          <p className="hint" id="rm-polls-hint">
            A poll closes as soon as enough people can make a day and you can too. Otherwise it
            waits for you to pick.
          </p>
        </div>
        <SaveRow
          changed={changed}
          saving={edit.isPending}
          saved={saved}
          failed={edit.error?.message}
          onDiscard={() => {
            setDraft(base)
            edit.reset()
          }}
        />
      </div>
    </form>
  )
}

/** Its public calendar feed. */
export function Feed({ plan }: { plan: CampaignPlan }) {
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
      <div className="panel-body stack gap-8">
        {plan.publicFeed ? (
          <>
            <div className="row">
              <input
                className="feed-url"
                readOnly
                value={plan.publicFeed}
                aria-label="Public calendar feed"
                onFocus={e => e.currentTarget.select()}
              />
              <Button className="copy" onClick={() => void copy(plan.publicFeed ?? '')}>
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <p className="muted small">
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
