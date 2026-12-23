import { useEffect, useState, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { InboxItem as Item } from '@kithtown/ui/react/inbox-item'
import { Status, type StatusTone } from '@kithtown/ui/react/status'
import { api, useAgenda, useCircles, useIntent } from '../api.ts'
import {
  useDoor,
  useGmCall,
  useInbox,
  useNewsRead,
  useRecap,
  useSuggestionRead,
  type InboxItem
} from '../inbox.ts'
import { NewsWords, newsTitle } from '../components/NewsWords.tsx'
import { ago, isoDay, listed, onDay, stamp } from '../format.ts'
import { needsAnswer } from '../components/AgendaRow.tsx'
import { GetJarvis } from '../components/GetJarvis.tsx'
import { InboxPoll } from '../components/InboxPoll.tsx'
import { ToTable } from '../components/To.tsx'

/**
 * The dashboard's home: everything waiting on you, newest first. Each item is
 * asked of the people the bot DMs about it, and each answer here is the DM's
 * own button, so answering in either place clears both.
 */
export function Inbox() {
  const inbox = useInbox()
  const circles = useCircles().data ?? []
  // What the last answer did, in Kith's words: the item itself leaves the list.
  const [done, setDone] = useState<ReactNode>(null)
  // It is news for a moment, then it goes, so it never sits beside later items.
  useEffect(() => {
    if (done === null) return
    const timer = setTimeout(() => setDone(null), 10_000)
    return () => clearTimeout(timer)
  }, [done])
  // "12 min ago" keeps counting while the page stays open.
  const [, setTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTick(n => n + 1), 60_000)
    return () => clearInterval(timer)
  }, [])
  const items = inbox.data?.items ?? []
  // Only the day itself brings a session here, so one still short of yeses is said to be on the Agenda.
  const agenda = useAgenda('mine')
  const unanswered = (agenda.data?.rows ?? []).some(needsAnswer)
  const circleName = (id: string) =>
    circles.length > 1 ? (circles.find(c => c.id === id)?.name ?? null) : null

  return (
    <main className="page dash-page">
      <div className="page-head">
        <h1>Inbox</h1>
      </div>

      {/* At the foot of the screen, out of the flow: the list never moves as it comes and goes. */}
      <div className="inbox-said" role="status">
        {done ? <div className="notice">{done}</div> : null}
      </div>
      {inbox.isError ? (
        <div className="notice error">
          <p>{inbox.error.message}</p>
          <GetJarvis />
        </div>
      ) : null}
      {inbox.isSuccess && items.length === 0 && !agenda.isPending ? (
        <p className="empty">
          {agenda.isError ? (
            // Not knowing what the Agenda holds, it says nothing about it.
            <>
              Nothing in your Inbox. <Link to="/agenda">Open your Agenda</Link>
            </>
          ) : unanswered ? (
            <>
              Nothing in your Inbox. <Link to="/agenda">See what needs your answer</Link>
            </>
          ) : (
            <>
              Nothing’s waiting on you. Nice. <Link to="/agenda">See what’s coming</Link>
            </>
          )}
        </p>
      ) : null}
      {items.length > 0 ? (
        // biome-ignore lint/a11y/noRedundantRoles: Safari drops a list's role once its markers are styled away
        <ul role="list" className="inbox">
          {items.map(item => (
            <li key={item.id}>
              <InboxEntry item={item} circle={circleName(item.circleId)} onDone={setDone} />
            </li>
          ))}
        </ul>
      ) : null}
    </main>
  )
}

const KIND: Record<InboxItem['kind'], { label: string; tone: StatusTone }> = {
  'on-hold': { label: 'On hold', tone: 'danger' },
  short: { label: 'Short of players', tone: 'warning' },
  door: { label: 'At the door', tone: 'warning' },
  poll: { label: 'Date poll', tone: 'warning' },
  recap: { label: 'Recap', tone: 'brand' },
  answer: { label: 'Today', tone: 'warning' },
  news: { label: 'News', tone: 'warning' },
  survey: { label: 'Survey', tone: 'brand' },
  'site-gone': { label: 'Deleted', tone: 'warning' },
  'stop-sign': { label: 'Stop sign', tone: 'danger' },
  suggestion: { label: 'Suggestion', tone: 'neutral' }
}

function InboxEntry({
  item,
  circle,
  onDone
}: {
  item: InboxItem
  circle: string | null
  onDone: (words: ReactNode) => void
}) {
  const kind = KIND[item.kind]
  const source = [item.table?.name, circle].filter(Boolean).join(' · ')

  const dayOnly = item.kind === 'suggestion' && item.dayOnly
  // A day-only time is the reader's own day, as `onDay` shows it.
  const datetime = dayOnly
    ? isoDay(new Date(item.at * 1000))
    : new Date(item.at * 1000).toISOString()
  const shell = (
    heading: string,
    detail: ReactNode,
    actions: ReactNode = null,
    below: ReactNode = null
  ) => (
    <>
      <Item heading={heading} time={dayOnly ? onDay(item.at) : ago(item.at)} datetime={datetime}>
        <Status slot="status" tone={kind.tone}>
          {kind.label}
        </Status>
        {source ? <span slot="source">{source}</span> : null}
        {detail}
        {actions}
      </Item>
      {below}
    </>
  )

  switch (item.kind) {
    case 'on-hold':
      return <OnHold item={item} shell={shell} onDone={onDone} />
    case 'short':
      return shell(
        `${item.session.title} is short of players`,
        <>
          {stamp(item.session.startsAt)}. {item.saidIn} of the {item.required} it needs said yes.
          {item.silent.length > 0 ? ` Not heard from: ${item.silent.join(', ')}.` : ''}
        </>,
        item.table ? (
          <span slot="actions">
            <ToTable kind="campaign" id={item.table.id} className="btn">
              Open the campaign
            </ToTable>
          </span>
        ) : null
      )
    case 'door':
      return <Door item={item} shell={shell} onDone={onDone} />
    case 'poll':
      return (
        <InboxPoll
          item={item}
          shell={shell}
          onDone={onDone}
          onRefused={error => onDone(refused(error))}
        />
      )
    case 'recap':
      return <Recap item={item} shell={shell} onDone={onDone} />
    case 'answer':
      return <Answer item={item} shell={shell} onDone={onDone} />
    case 'news':
      return <News item={item} shell={shell} onDone={onDone} />
    case 'stop-sign':
      return shell(
        item.person
          ? `${item.person.name} put up a stop sign at ${item.game}`
          : `A stop sign went up at ${item.game}`,
        <>
          Raised {onDay(item.at)}. Talk to your players before the next session.{' '}
          {deliveryLine(item.delivery)}
        </>,
        item.table ? (
          <span slot="actions">
            <ToTable kind="campaign" id={item.table.id} className="btn">
              Open the game
            </ToTable>
          </span>
        ) : null
      )
    case 'site-gone':
      return <SiteGone item={item} shell={shell} onDone={onDone} />
    case 'suggestion':
      return <Suggestion item={item} shell={shell} onDone={onDone} />
    case 'survey':
      return shell(
        item.title,
        <>Only whoever runs the campaign sees your answers.</>,
        <Button
          slot="actions"
          variant="primary"
          href={`/surveys/${encodeURIComponent(item.surveyId)}`}
        >
          Answer it
        </Button>
      )
  }
}

/**
 * A refusal, shown at the foot of the screen: the inbox is read again after it (it may have
 * been answered elsewhere), and the item may leave with any words beside it.
 */
const refused = (error: Error): ReactNode => <span className="inbox-error">{error.message}</span>

type Shell = (
  heading: string,
  detail: ReactNode,
  actions?: ReactNode,
  below?: ReactNode
) => ReactNode
type Of<K extends InboxItem['kind']> = Extract<InboxItem, { kind: K }>
interface EntryProps<K extends InboxItem['kind']> {
  item: Of<K>
  shell: Shell
  onDone: (words: ReactNode) => void
}

function OnHold({ item, shell, onDone }: EntryProps<'on-hold'>) {
  const call = useGmCall()
  const [confirming, setConfirming] = useState<'cancel' | 'play' | null>(null)
  const choose = (choice: 'cancel' | 'move' | 'play') => {
    onDone(null)
    call.mutate(
      { sessionId: item.session.id, choice, startsAt: item.session.startsAt, out: item.outKey },
      { onSuccess: result => onDone(result.message), onError: error => onDone(refused(error)) }
    )
  }
  const who = item.out.length > 0 ? listed(item.out) : 'Somebody'
  const title = item.session.title
  return shell(
    `${who} can’t make ${title}`,
    <>
      {stamp(item.session.startsAt)}. Everyone else counts as coming. The table can see it’s on
      hold, but no message goes out until you pick.
    </>,
    <>
      <Button
        slot="actions"
        variant="primary"
        disabled={call.isPending}
        onClick={() => setConfirming('play')}
      >
        Play without them
      </Button>
      <Button slot="actions" disabled={call.isPending} onClick={() => choose('move')}>
        Find another date
      </Button>
      <Button
        slot="actions"
        variant="danger"
        disabled={call.isPending}
        onClick={() => setConfirming('cancel')}
      >
        Call it off
      </Button>
    </>,
    <Confirm
      open={confirming !== null}
      heading={confirming === 'play' ? `Play without ${who}?` : `Call off ${title}?`}
      message={
        confirming === 'play'
          ? item.session.startsAt * 1000 > Date.now()
            ? `The table is told ${title} is on.`
            : `${title} shows as on for the whole table.`
          : `${stamp(item.session.startsAt)} is called off for the whole table, and comes off everyone’s calendar.`
      }
      confirmLabel={confirming === 'play' ? 'Play without them' : 'Call it off'}
      cancelLabel="Keep it on hold"
      {...(confirming === 'cancel' ? { danger: true } : {})}
      onStConfirm={() => {
        if (confirming) choose(confirming)
        setConfirming(null)
      }}
      onStCancel={() => setConfirming(null)}
    />
  )
}

function Door({ item, shell, onDone }: EntryProps<'door'>) {
  const door = useDoor()
  const [confirming, setConfirming] = useState(false)
  const answer = (value: 'let-in' | 'turn-away') => {
    onDone(null)
    door.mutate(
      { userId: item.person.id, circleId: item.circleId, answer: value },
      {
        onSuccess: result =>
          onDone(
            result.outcome === 'turned-away' ? (
              `${item.person.name} was turned away.${
                result.kept.length > 0
                  ? ` They keep their place at ${result.kept.join(', ')}, which had already started.`
                  : ''
              }`
            ) : result.inviteUrl ? (
              <>
                {item.person.name} is let in. If their DMs are closed, pass on their invite:{' '}
                <a href={result.inviteUrl}>{result.inviteUrl}</a>
              </>
            ) : (
              `${item.person.name} is let in.`
            )
          ),
        onError: error => onDone(refused(error))
      }
    )
  }
  return shell(
    `${item.person.name} is waiting to be let in`,
    <>
      {item.tables.length > 0
        ? `Signed up to ${item.tables.join(', ')}.`
        : 'Not signed up to a game yet.'}
    </>,
    <>
      <Button
        slot="actions"
        variant="primary"
        disabled={door.isPending}
        onClick={() => answer('let-in')}
      >
        Let them in
      </Button>
      <Button
        slot="actions"
        variant="danger"
        disabled={door.isPending}
        onClick={() => setConfirming(true)}
      >
        Turn them away
      </Button>
    </>,
    <Confirm
      open={confirming}
      heading={`Turn ${item.person.name} away?`}
      message="Their signups stay on hold, and they don’t get into the server."
      confirmLabel="Turn them away"
      cancelLabel="Keep them waiting"
      danger
      onStConfirm={() => {
        setConfirming(false)
        answer('turn-away')
      }}
      onStCancel={() => setConfirming(false)}
    />
  )
}

function Recap({ item, shell, onDone }: EntryProps<'recap'>) {
  const recap = useRecap()
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const field = `recap-${item.session.id}`
  return shell(
    `Write up ${item.session.title}`,
    <>Played {onDay(item.session.startsAt)}. The recap goes on the campaign’s page.</>,
    open ? null : (
      <Button slot="actions" variant="primary" onClick={() => setOpen(true)}>
        Write the recap
      </Button>
    ),
    open ? (
      <form
        className="panel inbox-form"
        onSubmit={event => {
          event.preventDefault()
          onDone(null)
          recap.mutate(
            { sessionId: item.session.id, body },
            {
              onSuccess: () =>
                onDone(
                  `The recap of ${item.session.title} is saved. If the campaign has a Discord channel, it’ll be there within a minute.`
                ),
              onError: error => onDone(refused(error))
            }
          )
        }}
      >
        <div className="field">
          <label htmlFor={field}>What happened</label>
          <textarea
            id={field}
            value={body}
            maxLength={4000}
            onChange={event => setBody(event.target.value)}
            required
          />
        </div>
        {recap.error ? <p className="notice error">{recap.error.message}</p> : null}
        <div className="row">
          <Button type="submit" variant="primary" disabled={recap.isPending || body.trim() === ''}>
            Save the recap
          </Button>
          <Button disabled={recap.isPending} onClick={() => setOpen(false)}>
            Not now
          </Button>
        </div>
      </form>
    ) : null
  )
}

function SiteGone({ item, shell, onDone }: EntryProps<'site-gone'>) {
  const client = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const name = item.table?.name ?? 'This campaign'
  const answer = useMutation({
    mutationFn: (choice: 'conclude' | 'keep') =>
      api(`/api/v1/campaigns/${encodeURIComponent(item.table?.id ?? '')}/site-gone`, {
        method: 'POST',
        body: { answer: choice }
      }),
    onSuccess: (_, choice) =>
      onDone(choice === 'conclude' ? `${name} is concluded.` : `${name} stays on Kith.town.`),
    onError: error => onDone(refused(error)),
    onSettled: () => client.invalidateQueries()
  })
  return shell(
    `${name} was deleted on ${item.site}`,
    <>
      It is still a campaign on Kith.town. Conclude it, which keeps its record, or keep it going
      here.
    </>,
    <>
      <Button
        slot="actions"
        variant="primary"
        disabled={answer.isPending}
        onClick={() => setConfirming(true)}
      >
        Conclude it
      </Button>
      <Button slot="actions" disabled={answer.isPending} onClick={() => answer.mutate('keep')}>
        Keep it
      </Button>
    </>,
    <Confirm
      open={confirming}
      heading={`Conclude ${name}?`}
      message="It ends for good and keeps its record. A concluded campaign can’t be started again."
      confirmLabel="Conclude it"
      cancelLabel="Not now"
      danger
      onStConfirm={() => {
        setConfirming(false)
        answer.mutate('conclude')
      }}
      onStCancel={() => setConfirming(false)}
    />
  )
}

function News({ item, shell, onDone }: EntryProps<'news'>) {
  const read = useNewsRead()
  const { session } = item
  return shell(
    newsTitle(item),
    <NewsWords item={item} />,
    <Button
      slot="actions"
      disabled={read.isPending}
      onClick={() => {
        onDone(null)
        read.mutate(
          { sessionId: session.id, newsId: item.newsId },
          { onError: error => onDone(refused(error)) }
        )
      }}
    >
      Got it
    </Button>
  )
}

function Suggestion({ item, shell, onDone }: EntryProps<'suggestion'>) {
  const mark = useSuggestionRead()
  return shell(
    `A suggestion for ${item.game}`,
    <>
      “{item.body}” {item.author ? `From ${item.author.name}.` : 'Left anonymously.'}
    </>,
    <Button
      slot="actions"
      disabled={mark.isPending}
      onClick={() => {
        onDone(null)
        mark.mutate(
          { suggestionId: item.suggestionId, read: true },
          {
            onSuccess: () => onDone(`The suggestion for ${item.game} is marked read.`),
            onError: error => onDone(refused(error))
          }
        )
      }}
    >
      Mark it read
    </Button>
  )
}

/** Whether a stop sign's alert reached anybody, in a sentence. */
function deliveryLine(delivery: {
  channel: boolean
  posted: boolean
  unconfirmed: boolean
  emailed: boolean
  lastError: string | null
}): string {
  const alert = delivery.posted
    ? 'The alert is up in the game’s Discord channel.'
    : delivery.unconfirmed
      ? 'Discord never confirmed the alert in the game’s channel.'
      : delivery.channel
        ? 'The alert hasn’t reached the game’s Discord channel.'
        : 'It has no Discord channel, so the alert is on the site alone.'
  return `${alert}${delivery.emailed ? ' An email went out about it too.' : ''}${delivery.lastError ? ` Last problem: ${delivery.lastError}` : ''}`
}

/**
 * A table's session today, as its reminder says: under the veto rule you are
 * already in and only Can't make it does anything; else, are you coming?
 */
function Answer({ item, shell, onDone }: EntryProps<'answer'>) {
  const intent = useIntent()
  const say = (answer: 'in' | 'out') => {
    onDone(null)
    intent.mutate(
      { sessionId: item.session.id, intent: answer, startsAt: item.session.startsAt },
      {
        onSuccess: () => onDone(answer === 'in' ? 'You’re in.' : 'Marked as can’t make it.'),
        onError: error => onDone(refused(error))
      }
    )
  }
  return shell(
    item.countedIn ? `${item.session.title} is today` : `Are you coming to ${item.session.title}?`,
    <>
      {stamp(item.session.startsAt)}.
      {item.intent === 'in'
        ? ' You’re in.'
        : item.countedIn
          ? ' You’re down as in.'
          : item.intent === 'maybe'
            ? ' You said maybe.'
            : null}
    </>,
    <span slot="actions">
      {item.countedIn ? null : (
        <>
          <Button variant="primary" disabled={intent.isPending} onClick={() => say('in')}>
            I’m in
          </Button>{' '}
        </>
      )}
      <Button disabled={intent.isPending} onClick={() => say('out')}>
        Can’t make it
      </Button>
    </span>
  )
}
