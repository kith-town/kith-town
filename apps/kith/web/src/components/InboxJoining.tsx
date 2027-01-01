import { useState } from 'react'
import type { StatusTone } from '@kithtown/ui/react/status'
import { type InboxItem, useAskAnswer, usePlaceSeen } from '../inbox.ts'
import { BlockPerson } from './BlockPerson.tsx'
import { DeclineAsk } from './DeclineAsk.tsx'
import { type EntryProps, refused } from './InboxEntry.tsx'
import { ToCampaign } from './To.tsx'
import { SendButton } from './SendButton.tsx'

/** What an ask came to, or a seat off the waitlist. */
export const ANSWERED: Record<
  Extract<InboxItem, { kind: 'place' }>['place'],
  { label: string; tone: StatusTone; heading: (name: string) => string; says: string }
> = {
  in: {
    label: 'You’re in',
    tone: 'brand',
    heading: (name: string) => `You’re in ${name}`,
    says: 'Its sessions show up on your Agenda.'
  },
  waitlisted: {
    label: 'On the waitlist',
    tone: 'warning',
    heading: (name: string) => `You’re on the waitlist for ${name}`,
    says: 'Its seats are full. You’re told when one opens up.'
  },
  declined: {
    label: 'Not this time',
    tone: 'neutral',
    heading: (name: string) => `Not this time for ${name}`,
    says: 'The GM can’t take you right now. An invite link from them still works.'
  },
  'left-out': {
    label: 'No seat',
    tone: 'neutral',
    heading: (name: string) => `${name} started without a seat for you`,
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
    `${item.person.name} asks to join ${item.table?.name ?? 'your campaign'}`,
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

export function Place({ item, shell, onDone }: EntryProps<'place'>) {
  const seen = usePlaceSeen()
  const name = item.table?.name ?? 'the campaign'
  return shell(
    ANSWERED[item.place].heading(name),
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
