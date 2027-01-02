import { useState } from 'react'
import type { StatusTone } from '@kithtown/ui/react/status'
import { type InboxItem, useAskAnswer, useInvitation, usePlaceSeen } from '../inbox.ts'
import { BlockPerson } from './BlockPerson.tsx'
import { DeclineAsk } from './DeclineAsk.tsx'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { ToCampaign } from './To.tsx'
import { SendButton } from './SendButton.tsx'

/** What an ask came to, or a seat off the waitlist. */
export const ANSWERED: Record<
  Extract<InboxItem, { kind: 'place' }>['place'],
  { label: string; tone: StatusTone; says: string }
> = {
  in: {
    label: 'You’re in',
    tone: 'brand',
    says: 'Its sessions show up on your Agenda.'
  },
  waitlisted: {
    label: 'On the waitlist',
    tone: 'warning',
    says: 'Its seats are full. You’re told when one opens up.'
  },
  declined: {
    label: 'Not this time',
    tone: 'neutral',
    says: 'The GM can’t take you right now. An invite link from them still works.'
  },
  'left-out': {
    label: 'No seat',
    tone: 'neutral',
    says: 'None came up in time. If one opens, the GM can still invite you.'
  }
}

export function Ask({ item, shell, onDone }: EntryProps<'ask'>) {
  const ask = useAskAnswer()
  const [declining, setDeclining] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const answer = (value: 'let-in' | 'decline') => {
    onDone(null)
    ask.mutate(
      { askId: item.askId, answer: value },
      { onSuccess: result => onDone(result.message), onError: error => onDone(refused(error)) }
    )
  }
  return shell(
    <>
      {item.message ? <span className="ask-message">“{item.message}”</span> : null}
      {item.full ? 'Every seat is taken.' : null}
    </>,
    <>
      <SendButton
        slot="actions"
        variant="primary"
        label={`Let them in: ${item.person.name}`}
        sending={ask.isPending}
        onClick={() => answer('let-in')}
      >
        Let them in
      </SendButton>
      <SendButton
        slot="actions"
        label={`Not this time: ${item.person.name}`}
        sending={ask.isPending}
        onClick={() => setDeclining(true)}
      >
        Not this time
      </SendButton>
      <SendButton
        slot="actions"
        variant="quiet"
        label={`Block ${item.person.name}`}
        sending={ask.isPending}
        onClick={() => setBlocking(true)}
      >
        Block
      </SendButton>
    </>,
    <>
      <DeclineAsk
        name={declining ? item.person.name : null}
        onClose={() => setDeclining(false)}
        onDecline={() => answer('decline')}
      />
      <BlockPerson
        person={blocking ? item.person : null}
        onClose={() => setBlocking(false)}
        onDone={onDone}
      />
    </>
  )
}

const JOINED = {
  in: (name: string) => `You’re in ${name}.`,
  waitlisted: (name: string) => `Every seat of ${name} is taken. You’re on its waitlist.`,
  declined: (name: string) => `You said not this time to ${name}.`
}

/** A GM wants to play again with the same group. */
export function Invited({ item, shell, onDone }: EntryProps<'invited'>) {
  const invitation = useInvitation()
  const name = item.table?.name ?? 'the campaign'
  const answer = (value: 'join' | 'decline') => {
    onDone(null)
    invitation.mutate(
      { campaignId: item.table?.id ?? '', answer: value },
      {
        onSuccess: ({ place }) => onDone(JOINED[place](name)),
        onError: error => onDone(refused(error))
      }
    )
  }
  return shell(
    'You played in the campaign before this one.',
    <>
      <SendButton
        slot="actions"
        variant="primary"
        label={`Join ${name}`}
        sending={invitation.isPending}
        onClick={() => answer('join')}
      >
        Join
      </SendButton>
      <SendButton
        slot="actions"
        label={`Not this time: ${name}`}
        sending={invitation.isPending}
        onClick={() => answer('decline')}
      >
        Not this time
      </SendButton>
    </>
  )
}

export function Place({ item, shell, onDone }: EntryProps<'place'>) {
  const seen = usePlaceSeen()
  return shell(
    ANSWERED[item.place].says,
    <>
      {item.table && (item.place === 'in' || item.place === 'waitlisted') ? (
        <span slot="actions">
          <ToCampaign id={item.table.id} className="btn">
            Open the campaign
          </ToCampaign>
        </span>
      ) : null}
      <SendButton
        slot="actions"
        sending={seen.isPending}
        onClick={() => seen.mutate(item.askId, { onError: error => onDone(refused(error)) })}
      >
        Got it
      </SendButton>
    </>
  )
}
