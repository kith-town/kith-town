import { useEffect, useRef } from 'react'
import { Button } from '@kithtown/ui/react/button'
import { type HearBy, useHearBy, useHearing } from '../account.ts'
import { Failed } from './Notice.tsx'
import { SendButton } from './SendButton.tsx'
import { ADD_EMAIL } from './SignIns.tsx'

/**
 * Asked of a player who has joined a campaign and never said: how they want to hear about sessions.
 * No answer is picked for them (Jrvs, 2026-12-16), and any of them ends the question, but for email
 * with no address to send it to: that asks for one. The game sites ask the same (`<st-hear-how>`).
 */
export function HearHow({ panel = false }: { panel?: boolean }) {
  const choice = useHearing()
  const set = useHearBy()
  const said = useRef<HTMLParagraphElement>(null)
  const now = set.data ?? choice.data
  const answered = set.isSuccess
  // The button pressed is gone, so the reader is put where the outcome is.
  useEffect(() => {
    if (answered) said.current?.focus()
  }, [answered])
  if (!now || (now.answered && !answered && !set.isPending)) return null
  const waits = now.by === 'email' && now.address === null
  const outcome: Record<HearBy, string> = {
    email: waits
      ? 'Kith.town has no email address of yours. Add one and the emails start.'
      : `Emails go to ${now.address}.`,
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
      {now.by !== null && (answered || waits) ? (
        <>
          <p role="status" tabIndex={-1} ref={said}>
            {outcome[now.by]}{' '}
            {waits ? null : (
              <>
                Change this in <a href="/account">Your account</a>.
              </>
            )}
          </p>
          {waits ? (
            <div className="row">
              <Button variant="primary" href={ADD_EMAIL}>
                Add an email address
              </Button>
              {button('here', 'Keep it on Kith.town')}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <p className="muted">
            Reminders, date polls, changes and recaps, for every campaign you’re in. Your Inbox has
            them either way.
          </p>
          <div className="row">
            {button('email', 'Email me')}
            {now.discord ? button('discord', 'DM me on Discord') : null}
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
