import { useEffect, useState, type ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { Button } from '@kithtown/ui/react/button'
import { Confirm } from '@kithtown/ui/react/confirm'
import { InboxItem as Item } from '@kithtown/ui/react/inbox-item'
import { Status, type StatusTone } from '@kithtown/ui/react/status'
import { useAgenda, useCircles, useIntent } from '../api.ts'
import {
  useGmCall,
  useInbox,
  useNewsRead,
  useNoRecap,
  useSuggestionRead,
  type InboxItem
} from '../inbox.ts'
import { AskDays } from '../components/AskDays.tsx'
import { RecapForm, useRecapDraft } from '../components/RecapForm.tsx'
import { readText } from '../drafts.ts'
import { NewHere, useNewHere } from '../components/NewHere.tsx'
import { NewsWords, newsTitle } from '../components/NewsWords.tsx'
import { CALL_OFF, callOffAsk } from '../call-off.ts'
import { ago, isoDay, listed, onDay, spoken, stamp } from '../format.ts'
import { needsAnswer } from '../components/AgendaRow.tsx'
import { type EntryProps, refused } from '../components/InboxEntry.tsx'
import { ANSWERED, Ask, Place } from '../components/InboxJoining.tsx'
import { InboxPoll } from '../components/InboxPoll.tsx'
import { ToTable } from '../components/To.tsx'
import { SiteGone } from '../components/InboxSiteGone.tsx'
import { SendButton } from '../components/SendButton.tsx'
import { useOpening } from '../opening.ts'
import { GhostMain, Ghosts } from '../components/Ghosts.tsx'
import { useTogether } from '../together.ts'
import { Unloaded } from '../components/Notice.tsx'
import { Counted, SideNav } from '../components/SideNav.tsx'
import { SplitPage } from '../components/SplitPage.tsx'

/**
 * Everything waiting on you: what somebody else waits for first, newest first in each. Each item is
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
  const newHere = useNewHere()
  const together = useTogether('', true)
  const unanswered = (agenda.data?.rows ?? []).some(needsAnswer)
  const circleName = (id: string) =>
    circles.length > 1 ? (circles.find(c => c.id === id)?.name ?? null) : null

  return (
    <InboxFrame items={items}>
      <div className="stack halves-main" {...together}>
        <Ghosts when={together} />

        {/* At the foot of the screen, out of the flow: the list never moves as it comes and goes. */}
        <div className="inbox-said" role="status">
          {done ? <div className="notice">{done}</div> : null}
        </div>
        <Unloaded what="Your inbox" query={inbox} />
        {inbox.isSuccess && items.length === 0 && newHere ? (
          <NewHere who={newHere} />
        ) : inbox.isSuccess && items.length === 0 && !agenda.isPending && newHere === null ? (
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
        {GROUPS.map(({ id, name, has }) => {
          const mine = items.filter(has)
          return mine.length > 0 ? (
            <section key={id} id={id} className="stack" style={{ gap: 12 }}>
              <h2 className="label">{name}</h2>
              {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops a list's role once its markers are styled away */}
              <ul role="list" className={id === 'later' ? 'inbox quiet' : 'inbox'}>
                {mine.map(item => (
                  <li key={item.id}>
                    <InboxEntry item={item} circle={circleName(item.circleId)} onDone={setDone} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null
        })}
      </div>
    </InboxFrame>
  )
}

/** What somebody can't go on without your answer to. The rest is news, and chores of your own. */
const WAITED_ON: ReadonlySet<InboxItem['kind']> = new Set([
  'on-hold',
  'short',
  'ask',
  'poll',
  'answer',
  'survey',
  'stop-sign'
])
const GROUPS = [
  {
    id: 'waiting',
    name: 'Someone is waiting',
    has: (item: InboxItem) => WAITED_ON.has(item.kind)
  },
  {
    id: 'later',
    name: 'When you have time',
    has: (item: InboxItem) => !WAITED_ON.has(item.kind)
  }
]

function InboxFrame({ items, children }: { items: InboxItem[]; children: ReactNode }) {
  return (
    <SplitPage
      name="Inbox"
      sideLabel="What is waiting"
      side={
        <SideNav label="On this page">
          {/* Both stand from the first, so neither comes in late: one with nothing in it is no link. */}
          {GROUPS.map(({ id, name, has }) => {
            const count = items.filter(has).length
            return count ? (
              <a key={id} href={`#${id}`}>
                <Counted count={count}>{name}</Counted>
              </a>
            ) : (
              <span key={id} className="none">
                {name}
              </span>
            )
          })}
        </SideNav>
      }
    >
      {children}
    </SplitPage>
  )
}

/** The Inbox before its answers. */
export const InboxBlank = () => (
  <InboxFrame items={[]}>
    <GhostMain />
  </InboxFrame>
)

const KIND: Record<Exclude<InboxItem['kind'], 'place'>, { label: string; tone: StatusTone }> = {
  'on-hold': { label: 'On hold', tone: 'danger' },
  short: { label: 'Short of players', tone: 'warning' },
  ask: { label: 'Asking to join', tone: 'warning' },
  'server-invite': { label: 'Discord invite', tone: 'brand' },
  poll: { label: 'Date poll', tone: 'warning' },
  recap: { label: 'Recap', tone: 'brand' },
  answer: { label: 'Today', tone: 'warning' },
  news: { label: 'News', tone: 'warning' },
  survey: { label: 'Survey', tone: 'brand' },
  'site-gone': { label: 'Deleted', tone: 'warning' },
  'account-off': { label: 'Account deactivated', tone: 'neutral' },
  'stop-sign': { label: 'Stop Sign', tone: 'danger' },
  suggestion: { label: 'Suggestion', tone: 'neutral' },
  lines: { label: 'Lines and veils', tone: 'neutral' }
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
  const kind = item.kind === 'place' ? ANSWERED[item.place] : KIND[item.kind]
  const source = [item.table?.name, circle].filter(Boolean).join(', ')

  const dayOnly = item.kind === 'lines' || (item.kind === 'suggestion' && item.dayOnly)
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
      <Item
        heading={heading}
        time={dayOnly ? onDay(item.at) : ago(item.at)}
        datetime={datetime}
        quiet={!WAITED_ON.has(item.kind)}
      >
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
        `${titled(item)} is short of players`,
        <>
          {stamp(item.session.startsAt)}. {item.saidIn} of the {item.required} it needs said yes.
          {item.silent.length > 0 ? ` No answer yet: ${item.silent.join(', ')}.` : ''}
        </>,
        item.table ? (
          <span slot="actions">
            <ToTable kind="campaign" id={item.table.id} className="btn primary">
              Open campaign
            </ToTable>
          </span>
        ) : null
      )
    case 'ask':
      return <Ask item={item} shell={shell} onDone={onDone} />
    case 'place':
      return <Place item={item} shell={shell} onDone={onDone} />
    case 'server-invite':
      return shell(
        `Join ${item.circle} on Discord`,
        <>
          Your campaign there has a Discord server. This invite is yours alone, and goes from here a
          little after you use it.
        </>,
        <Button slot="actions" href={item.url} target="_blank">
          Join the server
        </Button>
      )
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
          ? `${item.person.name} put up a Stop Sign at ${item.game}`
          : `A Stop Sign went up at ${item.game}`,
        <>
          Raised {onDay(item.at)}. Talk to your players before the next session.{' '}
          {deliveryLine(item.delivery)}
        </>,
        item.table ? (
          <span slot="actions">
            <ToTable kind="campaign" id={item.table.id} className="btn primary">
              Open campaign
            </ToTable>
          </span>
        ) : null
      )
    case 'site-gone':
      return <SiteGone item={item} shell={shell} onDone={onDone} />
    case 'account-off':
      return shell(
        `${item.who} has deactivated their Kith.town account`,
        <>
          They’re still {item.signedUp ? 'signed up to' : 'in the party of'}{' '}
          {item.table?.name ?? 'the campaign'}, and still counted{item.signedUp ? '' : ' as coming'}
          . Take them off if they’ve left it.
        </>,
        item.table ? (
          <Button slot="actions" href={`/games/${encodeURIComponent(item.table.id)}/party`}>
            Open Party
          </Button>
        ) : null
      )
    case 'suggestion':
      return <Suggestion item={item} shell={shell} onDone={onDone} />
    case 'lines':
      return <Lines item={item} shell={shell} onDone={onDone} />
    case 'survey':
      return shell(
        item.title,
        <>Only whoever runs the campaign sees your answers.</>,
        <Button
          slot="actions"
          variant="primary"
          href={`/surveys/${encodeURIComponent(item.surveyId)}`}
        >
          Answer survey
        </Button>
      )
  }
}

/** Its session in a sentence: "Session 4 of The Ember Court". */
const titled = ({
  session,
  table
}: Extract<InboxItem, { kind: 'on-hold' | 'short' | 'recap' | 'answer' }>) =>
  spoken(session.title, table?.name)

type Slots = { startsAt: number; endsAt: number }[]

function OnHold({ item, shell, onDone }: EntryProps<'on-hold'>) {
  const call = useGmCall()
  const [confirming, setConfirming] = useState<'cancel' | 'play' | null>(null)
  const [picking, setPicking] = useState(false)
  const choose = (choice: 'cancel' | 'move' | 'play', more: { slots?: Slots } = {}) => {
    onDone(null)
    const { id: sessionId, startsAt } = item.session
    call.mutate(
      { sessionId, choice, startsAt, out: item.outKey, ...more },
      { onSuccess: result => onDone(result.message), onError: error => onDone(refused(error)) }
    )
  }
  const who = item.out.length > 0 ? listed(item.out) : 'Somebody'
  const title = titled(item)
  const off = callOffAsk(title, item.session.startsAt, item.tellsDiscord)
  return shell(
    `${who} can’t make ${title}`,
    <>
      {stamp(item.session.startsAt)}. Everyone else counts as coming. The table can see it’s on
      hold, but no message goes out until you pick.
    </>,
    <>
      <SendButton
        slot="actions"
        variant="primary"
        sending={call.isPending}
        onClick={() => setConfirming('play')}
      >
        Play without them
      </SendButton>
      <SendButton slot="actions" sending={call.isPending} onClick={() => setPicking(true)}>
        Find another date
      </SendButton>
      <SendButton slot="actions" sending={call.isPending} onClick={() => setConfirming('cancel')}>
        {CALL_OFF}
      </SendButton>
    </>,
    <>
      {picking ? (
        <AskDays
          key={item.session.startsAt}
          session={item.session}
          busy={call.isPending}
          onAsk={slots => choose('move', { slots })}
          onClose={() => setPicking(false)}
        />
      ) : null}
      <Confirm
        open={confirming !== null}
        heading={confirming === 'play' ? `Play without ${who}?` : off.heading}
        message={
          confirming === 'play'
            ? item.tellsDiscord && item.session.startsAt * 1000 > Date.now()
              ? `The table is told ${title} is on.`
              : `${title} shows as on for the whole table.`
            : off.message
        }
        confirmLabel={confirming === 'play' ? 'Play without them' : off.label}
        cancelLabel={confirming === 'play' ? 'Cancel' : off.keep}
        onStConfirm={() => {
          if (confirming) choose(confirming)
          setConfirming(null)
        }}
        onStCancel={() => setConfirming(null)}
      />
    </>
  )
}

function Recap({ item, shell, onDone }: EntryProps<'recap'>) {
  const none = useNoRecap()
  const [open, setOpen] = useState(false)
  const { opener, opened } = useOpening(open)
  const { id, startsAt } = item.session
  const title = titled(item)
  const begun = readText(useRecapDraft(id)) !== undefined
  return shell(
    `Write up ${title}`,
    <>Played {onDay(startsAt)}. Everybody in the campaign can read it.</>,
    open ? null : (
      <>
        <SendButton
          ref={opener()}
          slot="actions"
          label={`${begun ? 'Go on with the recap' : 'Write the recap'}: ${title}`}
          sending={none.isPending}
          onClick={() => setOpen(true)}
        >
          {begun ? 'Go on with the recap' : 'Write the recap'}
        </SendButton>
        <SendButton
          slot="actions"
          label={`No recap for this one: ${title}`}
          sending={none.isPending}
          onClick={() => {
            onDone(null)
            none.mutate(id, {
              onSuccess: () =>
                onDone(`No recap for ${title}. You can still write one from the session’s page.`),
              onError: error => onDone(refused(error))
            })
          }}
        >
          No recap for this one
        </SendButton>
      </>
    ),
    open ? (
      <div ref={opened}>
        <RecapForm
          sessionId={id}
          onSaved={() =>
            onDone(
              `The recap of ${title} is saved. If the campaign has a Discord channel, it’ll be there within a minute.`
            )
          }
          onRefused={error => onDone(refused(error))}
          onClose={() => setOpen(false)}
        />
      </div>
    ) : null
  )
}

function News({ item, shell, onDone }: EntryProps<'news'>) {
  const read = useNewsRead()
  const { session } = item
  return shell(
    newsTitle(item),
    <NewsWords item={item} />,
    <SendButton
      slot="actions"
      label={`Got it: ${newsTitle(item)}`}
      sending={read.isPending}
      onClick={() => {
        onDone(null)
        read.mutate(
          { sessionId: session.id, newsId: item.newsId },
          { onError: error => onDone(refused(error)) }
        )
      }}
    >
      Got it
    </SendButton>
  )
}

function Suggestion({ item, shell, onDone }: EntryProps<'suggestion'>) {
  const mark = useSuggestionRead()
  return shell(
    `A suggestion for ${item.game}`,
    <>
      “{item.body}” {item.author ? `From ${item.author.name}.` : 'Left anonymously.'}
    </>,
    <SendButton
      slot="actions"
      label={`Mark as read: suggestion for ${item.game}`}
      sending={mark.isPending}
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
      Mark as read
    </SendButton>
  )
}

/** A new line or veil: never whose, nor what it says. Opening the list is reading it. */
function Lines({ item, shell, onDone }: EntryProps<'lines'>) {
  const mark = useSuggestionRead()
  const navigate = useNavigate()
  return shell(
    `New line or veil in ${item.game}`,
    null,
    <SendButton
      slot="actions"
      label={`Open the list: lines and veils of ${item.game}`}
      sending={mark.isPending}
      onClick={() => {
        onDone(null)
        mark.mutate({ suggestionId: item.suggestionId, read: true })
        if (item.table)
          void navigate({ to: '/games/$slug', params: { slug: item.table.id }, hash: 'lines' })
      }}
    >
      Open the list
    </SendButton>
  )
}

/** Whether a stop sign's alert reached anybody, in a sentence. */
function deliveryLine(delivery: {
  channel: boolean
  posted: boolean
  unconfirmed: boolean
  emailed: boolean
}): string {
  const alert = delivery.posted
    ? 'The alert is up in the campaign’s Discord channel.'
    : delivery.unconfirmed
      ? 'Discord never confirmed the alert in the campaign’s channel.'
      : delivery.channel
        ? 'The party hasn’t been told in Discord. Check in with them yourself.'
        : 'It has no Discord channel, so the alert is on the site alone.'
  return `${alert}${delivery.emailed ? ' An email went out about it too.' : ''}`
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
    item.countedIn ? `${titled(item)} is today` : `Are you coming to ${titled(item)}?`,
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
          <SendButton variant="primary" sending={intent.isPending} onClick={() => say('in')}>
            I’m in
          </SendButton>{' '}
        </>
      )}
      <SendButton sending={intent.isPending} onClick={() => say('out')}>
        Can’t make it
      </SendButton>
    </span>
  )
}
