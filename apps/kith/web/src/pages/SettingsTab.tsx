import { Navigate, useParams, useRouterState } from '@tanstack/react-router'
import { useCampaignPlan, useCircles, type CampaignPlan } from '../api.ts'
import { useCampaign } from '../campaign.ts'
import { CampaignConductForm } from '../components/ConductForm.tsx'
import { ConnectServer } from '../components/ConnectServer.tsx'
import { Embed } from '../components/Embed.tsx'
import { Conclude } from '../components/Lifecycle.tsx'
import { MakeOn } from '../components/MakeOn.tsx'
import { MoveCircle } from '../components/MoveCircle.tsx'
import { Unloaded } from '../components/Notice.tsx'
import { PageWords } from '../components/PageWords.tsx'
import { Feed, RemindersForm } from '../components/Reminders.tsx'
import { SettingsForm } from '../components/SettingsForm.tsx'
import { useDraftKey } from '../kept-edit.ts'
import { isPart, partWas, type Part } from '../settings-parts.ts'

/**
 * A campaign's Settings tab, its GM's: what every campaign sets, and its break or its end. The rest
 * is behind links in the side (`SettingsSide`), a page each (`SettingsPart`).
 */
export function SettingsTab() {
  const { slug } = useCampaign()
  const hash = useRouterState({ select: state => state.location.hash })
  const moved = partWas(hash)
  const plan = useCampaignPlan(slug)
  // Its channels are its circle's: what was left unsaved stays with the circle it was of.
  const kept = useDraftKey('settings', slug, plan.data?.circleId ?? '')
  if (moved)
    return (
      <Navigate
        to="/games/$slug/settings/$part"
        params={{ slug, part: moved.part }}
        hash={moved.hash}
        replace
      />
    )
  return (
    <>
      <Unloaded what="This campaign" query={plan} />
      {plan.data ? (
        <>
          {/* Keyed by the table and its circle, so moving to another of either starts its form afresh. */}
          <SettingsForm key={kept} kept={kept} plan={plan.data} part="main" />
          <Conclude key={plan.data.id} plan={plan.data} />
        </>
      ) : null}
    </>
  )
}

/** One of the parts of Settings with an address of its own. */
export function SettingsPart() {
  const { slug } = useCampaign()
  const { part } = useParams({ from: '/shell/games/$slug/settings/$part' })
  const plan = useCampaignPlan(slug)
  if (!isPart(part)) return <Navigate to="/games/$slug/settings" params={{ slug }} replace />
  if (part === 'page') return <PageWords id={slug} />
  if (part === 'conduct') return <CampaignConductForm key={slug} id={slug} />
  return (
    <>
      <Unloaded what="This campaign" query={plan} />
      {plan.data ? <PlanPart part={part} plan={plan.data} /> : null}
    </>
  )
}

function PlanPart({ part, plan }: { part: Exclude<Part, 'page' | 'conduct'>; plan: CampaignPlan }) {
  const kept = useDraftKey('settings', plan.id, plan.circleId, part)
  if (part === 'discord') return <Discord key={kept} kept={kept} plan={plan} />
  if (part === 'reminders')
    return (
      <>
        <RemindersForm key={plan.id} plan={plan} />
        <Feed plan={plan} />
      </>
    )
  return (
    <>
      <SettingsForm key={kept} kept={kept} plan={plan} part="more" />
      <MakeOn key={plan.id} plan={plan} />
      {plan.runsCircle ? <MoveCircle plan={plan} /> : null}
      <Embed id={plan.id} />
    </>
  )
}

/** Its channel and role in the server, or the way to connect one. */
function Discord({ kept, plan }: { kept: string; plan: CampaignPlan }) {
  const circles = useCircles()
  if (!plan.runsCircle)
    return (
      <section className="panel" id="discord">
        <h2 className="panel-head label">Discord</h2>
        <p className="panel-body muted">
          This campaign is in somebody else’s circle. If it uses Discord, they pick its channel and
          role.
        </p>
      </section>
    )
  // Not known yet is neither; a list that won't load must not hide what is picked.
  if (!circles.data && !circles.isError) return null
  const connected = circles.data?.some(c => c.id === plan.circleId && c.connected) ?? true
  return (
    <>
      {connected ? null : <ConnectServer id={plan.circleId} />}
      {connected || plan.staging ? <SettingsForm kept={kept} plan={plan} part="discord" /> : null}
    </>
  )
}
