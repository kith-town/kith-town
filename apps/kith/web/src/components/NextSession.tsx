import type { ReactNode } from 'react'
import type { AgendaRow as Row } from '../api.ts'
import { dayAndTime, inDays } from '../format.ts'
import { AgendaRow } from './AgendaRow.tsx'
import { outOf, type SessionPlan } from '../session.ts'

const SAID = { in: 'In', maybe: 'Maybe', out: 'Can’t make it' } as const

/** How far off it is, unless its day already says so. */
export const soon = (startsAt: number) => {
  const away = inDays(startsAt)
  return away.startsWith('in ') ? away : null
}

/** A table's next session, in the side of its GM's pages: when and where, and what each player has said. */
export function NextSession({ plan }: { plan: SessionPlan }) {
  const quietIsYes = plan.quorum.rule === 'unanimous'
  const roster = [...plan.roster.filter(r => !r.ghost), ...plan.roster.filter(r => r.ghost)]
  const out = outOf(plan).length
  return (
    <>
      <section className="side-box">
        <h2>Next session</h2>
        <p className="when">{dayAndTime(plan.startsAt)}</p>
        <p className="muted">{[soon(plan.startsAt), plan.location].filter(Boolean).join(', ')}</p>
        <p>
          {quietIsYes
            ? out
              ? `${out} can’t make it`
              : 'Everyone’s counted as coming'
            : `${plan.quorum.saidIn} in${plan.quorum.required ? ` of the ${plan.quorum.required} it needs` : ''}`}
        </p>
      </section>
      {/* On a phone the page lists them, under the tabs. */}
      <section className="side-box beside-only">
        <h2>Who’s coming</h2>
        {roster.length ? (
          <ul className="side-list">
            {roster.map(seat => (
              <li key={seat.userId}>
                <span>{seat.name}</span>
                <span className={seat.intent && !seat.ghost ? `answer ${seat.intent}` : 'muted'}>
                  {seat.ghost
                    ? 'Ghost'
                    : seat.intent
                      ? SAID[seat.intent]
                      : quietIsYes && seat.onRoster
                        ? 'Counted as coming'
                        : 'No answer yet'}
                </span>
                {seat.note && !seat.ghost ? (
                  <span className="side-note muted">{seat.note}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nobody’s on its roster.</p>
        )}
      </section>
    </>
  )
}

/** Your next session and your answer to it, in a page's side, where the eye lands first. */
export function NextUp({
  row,
  within = null,
  children
}: {
  row: Row
  /** The campaign whose page this is on, whose name the row then leaves out. */
  within?: string | null
  children?: ReactNode
}) {
  return (
    <section className="side-box next-up">
      <h2>Next session</h2>
      <p className="when">{dayAndTime(row.startsAt)}</p>
      {soon(row.startsAt) ? <p className="muted">{soon(row.startsAt)}</p> : null}
      <AgendaRow row={row} within={within} tally={false} />
      {children}
    </section>
  )
}
