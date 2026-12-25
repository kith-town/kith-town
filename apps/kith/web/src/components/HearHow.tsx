import { useEffect, useRef } from 'react'
import { type HearBy, useEmailReminders, useHearBy } from '../account.ts'
import { useMe } from '../api.ts'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'

/**
 * Asked of a player who has joined a campaign and never said: how they want to hear about sessions.
 * No answer is picked for them (Jrvs, 2026-12-16), and any of them ends the question.
 * Each is offered only to somebody it can reach.
 */
export function HearHow({ panel = false }: { panel?: boolean }) {
  const me = useMe()
  const choice = useEmailReminders()
  const discord = me.data?.signedIn === true && Boolean(me.data.discord)
  const set = useHearBy(discord)
  const said = useRef<HTMLParagraphElement>(null)
  const answered = set.isSuccess
  // The button pressed is gone, so the reader is put where the outcome is.
  useEffect(() => {
    if (answered) said.current?.focus()
  }, [answered])
  if (!choice.data || (choice.data.answered && !answered && !set.isPending)) return null
  const { address } = choice.data
  if (!address && !discord) return null
  const outcome: Record<HearBy, string> = {
    email: `Emails go to ${address}.`,
    discord:
      'The bot DMs you about every campaign with a Discord server you’re in. Any other stays in your Inbox here.',
    here: 'It all stays in your Inbox here.'
  }
  const button = (by: HearBy, label: string) => (
    <SendButton sending={set.isPending} onClick={() => set.mutate(by)}>
      {label}
    </SendButton>
  )
  const body = (
    <>
      {answered ? (
        <p role="status" tabIndex={-1} ref={said}>
          {outcome[set.data]} Change this in <a href="/account">Your account</a>.
        </p>
      ) : (
        <>
          <p className="muted">
            Reminders, date polls and changes, for every campaign you’re in. Your Inbox has them
            either way.
          </p>
          <div className="row">
            {address ? button('email', 'Email me') : null}
            {discord ? button('discord', 'DM me on Discord') : null}
            {button('here', 'Keep it on Kith.town')}
          </div>
        </>
      )}
      {set.error ? <Failed>{set.error.message}</Failed> : null}
    </>
  )
  const heading = <h2>How do you want to hear about sessions?</h2>
  return panel ? (
    <section className="panel" id="hear-how">
      <div className="panel-head label">{heading}</div>
      <div className="panel-body stack gap-12">{body}</div>
    </section>
  ) : (
    <div className="stack gap-12">
      {heading}
      {body}
    </div>
  )
}
