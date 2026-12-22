import { Confirm } from '@kithtown/ui/react/confirm'
import type { CampaignPlan } from '../api.ts'
import { onDay, sessionOf, time } from '../format.ts'

type Upcoming = CampaignPlan['upcoming'][number]

/**
 * The session of its campaign still on while another would be, or null. One that
 * starts at the very same time is no question: Kith.town refuses that itself.
 */
export function overlapping(
  plan: CampaignPlan,
  { startsAt, endsAt }: { startsAt: number; endsAt: number },
  except?: string
): Upcoming | null {
  const others = plan.upcoming.filter(s => s.sessionId !== except)
  if (others.some(s => s.startsAt === startsAt)) return null
  return others.find(s => s.startsAt < endsAt && startsAt < s.endsAt) ?? null
}

/** Two sessions of one campaign at once are rarely meant, so it asks first. */
export function OverlapAsk({
  plan,
  other,
  question,
  yes,
  onYes,
  onNo
}: {
  plan: CampaignPlan
  other: Upcoming | null
  question: string
  yes: string
  onYes: () => void
  onNo: () => void
}) {
  const name = other ? (sessionOf(other.title, plan.name) ?? other.title) : ''
  return (
    <Confirm
      open={other !== null}
      heading={other ? `${name} is on at the same time` : ''}
      message={
        other
          ? `${name} is ${onDay(other.startsAt)}, ${time(other.startsAt)} to ${time(other.endsAt)}. ${question}`
          : ''
      }
      confirmLabel={yes}
      cancelLabel="Go back"
      onStConfirm={onYes}
      onStCancel={onNo}
    />
  )
}
