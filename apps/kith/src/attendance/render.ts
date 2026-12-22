import { encodeCustomId } from '../discord/custom-id.ts'
import { ButtonStyle, ComponentType } from '../discord/types.ts'
import { sessionTitle, type ProjectionTarget } from '../projection/target.ts'
import { escapeMarkdown } from '../discord/markdown.ts'

export { escapeMarkdown }
import { suggestRow } from '../polls/buttons.ts'
import { quorumLine, quorumOf, type Quorum, type RuleKind } from './quorum.ts'
import { isDayOf } from './day-of.ts'
import { type DiscordId, type PersonId, mention } from '../people.ts'

/**
 * The attendance post, rendered from D1 and nothing else.
 *
 * A post is a snapshot. Kith never edits one from the outside — the only write
 * is a click rewriting the message it came from — so the post carries an as-of
 * line and a Refresh button, and that is the whole story of how a stale reading
 * becomes current.
 *
 * This function is pure on purpose: the clock arrives as an argument, so what a
 * click renders is exactly what a test can render.
 */
export interface AttendanceRow {
  userId: PersonId
  /** Who to mention, or null for somebody without Discord, who is named instead. */
  discordId: DiscordId | null
  /** Display name at the time they clicked; `users` holds it as a cache. */
  name: string
  intent: 'in' | 'out' | 'maybe' | null
  note: string | null
  /**
   * Whether this person is *assigned* to the session, rather than somebody who
   * answered about it.
   *
   * Nearly everybody is both. The two come apart for exactly one person — one who
   * answered and has since left the roster — and that person is why this is a
   * field rather than an assumption. Under the veto rule a single `out` moves the
   * evening, and an `out` left behind by somebody no longer at the table would
   * move it for ever, with nothing anyone could click to put it back.
   *
   * So the rule reads this and not the answer alone: a veto is a seat saying it
   * cannot make the date. The tallies above go on counting every answer, because
   * an answer is still true of the person who gave it.
   */
  onRoster: boolean
  /**
   * They answered, and are a ghost now: they keep a seat but don't play
   * (`campaigns/ghosts.ts`), so unlike a guest's, their `in` brings nobody.
   */
  ghost?: boolean
}

export interface AttendanceView {
  target: ProjectionTarget
  rows: AttendanceRow[]
  asOf: Date
}

export interface MessagePayload {
  content: string
  components: Record<string, unknown>[]
  /**
   * `parse: []` is the important half: it turns off @everyone, @here and every
   * role mention Kith did not name on purpose. `roles` and `users` are then the
   * exhaustive list of what may actually fire.
   */
  allowed_mentions: { parse: never[]; roles: string[]; users?: string[] }
}

export function renderAttendancePost(view: AttendanceView): MessagePayload {
  return dayOfWindow(view) ? renderDayOfPost(view) : renderSignupPost(view)
}

/**
 * Which post a click is rewriting, worked out from D1 and the clock rather than
 * from the message — a post is never read back.
 *
 * A running campaign's session is reminded on the day, so a click in the last
 * day before it starts is a click on the reminder (or on an older signup post,
 * which can then honestly become one: the heading says when it starts, not
 * "today"). Anything further out is a signup post left from before running
 * campaigns stopped taking signups, and it keeps its five buttons. A game day's
 * session always has the signup post.
 */
export function dayOfWindow({ target, asOf }: Pick<AttendanceView, 'target' | 'asOf'>): boolean {
  return isDayOf(target) && unix(asOf) >= target.session.startsAt - DAY_OF_WINDOW
}

const DAY_OF_WINDOW = 24 * 3600

/** The signup post: In / Out / Maybe / Note / Refresh, and Suggest another day. */
export function renderSignupPost({ target, rows, asOf }: AttendanceView): MessagePayload {
  const { session, campaign } = target

  // Three passes, because a post over Discord's 2000 characters is not a post
  // that reads badly — it is a post whose every later click is rejected, and
  // under send-only there is no shortening it afterwards. Notes go first, then
  // the names themselves, leaving the counts that actually answer the question.
  let content = compose(target, rows, asOf, { notes: true, names: true })
  if (content.length > LIMIT) content = compose(target, rows, asOf, { notes: false, names: true })
  if (content.length > LIMIT) content = compose(target, rows, asOf, { notes: false, names: false })

  return {
    content,
    components: [buttons(session.id), suggestRow(session.id)],
    // The roster is the audience, and only the roster: a mention Kith did not
    // mean — @everyone, or a user id that wandered in from a note — cannot fire.
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}

/** Discord's ceiling is 2000; the slack absorbs the characters escaping adds. */
export const LIMIT = 1900

/** How much of each row survives this pass. */
interface Detail {
  notes: boolean
  names: boolean
  /** The day-of reminder's words rather than the signup post's. */
  dayOf?: boolean
}

function compose(
  target: ProjectionTarget,
  rows: AttendanceRow[],
  asOf: Date,
  detail: Detail
): string {
  const { session } = target
  const verdict = quorumOf(target, rows)
  const off = detail.dayOf ? calledOff(verdict) : null
  const lines = detail.dayOf
    ? [
        off === 'cancelled'
          ? `**CANCELLED** ${heading(target)}`
          : off === 'veto'
            ? `**ON HOLD** ${heading(target)}`
            : `${heading(target)} starts <t:${session.startsAt}:R>!`,
        `<t:${session.startsAt}:t> → <t:${session.endsAt}:t>`
      ]
    : [heading(target), when(session.startsAt, session.endsAt)]

  if (session.location) lines.push(escapeMarkdown(session.location))
  lines.push('')

  const labels = detail.dayOf
    ? ([
        ['in', HELL_YEAH],
        ['out', 'Can’t make it'],
        ['maybe', 'Maybe']
      ] as const)
    : ([
        ['in', 'In'],
        ['out', 'Out'],
        ['maybe', 'Maybe']
      ] as const)

  for (const [intent, label] of labels) {
    const named = rows.filter(row => row.intent === intent)
    if (named.length === 0) continue
    const who = detail.names ? ` — ${named.map(row => name(row, detail)).join(', ')}` : ''
    lines.push(`**${label} (${named.length})**${who}`)
  }

  // A note without an answer is still something the others should see.
  const unanswered = rows.filter(row => row.intent === null && row.note)
  const showNotes = detail.notes && detail.names && unanswered.length > 0
  if (showNotes) {
    lines.push(`**Notes** — ${unanswered.map(row => name(row, detail)).join(', ')}`)
  }

  // The people on the roster who have not answered. This is the half of the
  // question "four in" cannot answer on its own, and it is deliberately not a
  // tally of "out": silence is silence. Anyone whose note is already above is
  // not repeated here — they have been heard from, just not answered.
  // Anyone with no intent who is not already named in the Notes line *of this
  // pass*. The truncation passes drop Notes, and somebody who left a note but no
  // answer would then appear nowhere at all — which also made the count smaller
  // than the roster and turned a shortened post into a quietly wrong one.
  const silent = rows.filter(row => row.intent === null && !(showNotes && row.note))
  if (silent.length > 0) {
    const who = detail.names ? ` — ${silent.map(row => name(row, detail)).join(', ')}` : ''
    lines.push(`**Not heard from (${silent.length})**${who}`)
  }

  if (rows.length === 0 && !detail.dayOf) lines.push('*Nobody’s answered yet.*')

  // Does it run. Last, because it is the answer and the tallies above are the
  // working — and it survives every truncation pass, because a post shortened
  // past the one line that answers the question is a post worth nothing. In the
  // words of the button the reader actually has.
  //
  // Except on the day, under the veto rule. A running table is on unless it is
  // not, so the reminder says nothing about it until it is not — and then the
  // heading says ON HOLD (somebody is out, and the GM is deciding) or CANCELLED. A line saying "on" was the post saying the
  // thing everybody already assumed. A campaign that opted into a quorum still
  // gets its tally, because there "on" is not the default.
  if (detail.dayOf && verdict.rule === 'unanimous') {
    if (off === 'veto') {
      lines.push(
        '',
        '-# Somebody can’t make it, so it’s on hold while the GM decides: call it off, or find a new date.'
      )
    }
  } else {
    const quorum = quorumLine(verdict, detail.dayOf ? CANT_MAKE_IT : 'Out')
    if (quorum) lines.push('', quorum)
  }

  // The day-of post has no Refresh: every click rewrites it with a fresh reading.
  lines.push(
    '',
    detail.dayOf
      ? `-# As of <t:${unix(asOf)}:R>.`
      : `-# As of <t:${unix(asOf)}:R>. Refresh for a fresh reading.`
  )
  return lines.join('\n')
}

/**
 * A running campaign's day-of reminder: when it starts, and two buttons.
 *
 * The same post underneath — the same session, the same `attend` ids, the same
 * click path rewriting it with UPDATE_MESSAGE — so a click on **I can't make it**
 * is an `out`, and under the unanimous rule an `out` from the roster is what
 * moves the evening to a date poll. Only the words are different, because the
 * table is not being asked to sign up for a game it is already playing.
 *
 * No Maybe, no Note, no Refresh, no Suggest buttons: a reminder on the day wants
 * one of two answers, and every click rewrites the post with a fresh reading
 * anyway. An answer or note given elsewhere (the site, an older post) still
 * shows, because the tallies are the same tallies.
 */
export function renderDayOfPost({ target, rows, asOf }: AttendanceView): MessagePayload {
  const { session, campaign } = target

  const dayOf = { dayOf: true }
  let content = compose(target, rows, asOf, { notes: true, names: true, ...dayOf })
  if (content.length > LIMIT)
    content = compose(target, rows, asOf, { notes: false, names: true, ...dayOf })
  if (content.length > LIMIT)
    content = compose(target, rows, asOf, { notes: false, names: false, ...dayOf })

  // A called-off session takes no answers (`takesIntent` refuses them), so it
  // offers none. Otherwise **Hell yeah** goes once the whole roster has said it:
  // the buttons are one row shared by everybody reading the message, so "gone
  // for the person who clicked it" is not something a channel message can do,
  // and gone for everybody after the first click would take it from the rest.
  const closed = session.state === 'CANCELLED' || session.state === 'PLAYED'
  const roster = rows.filter(row => row.onRoster)
  // While the campaign forms its roster still grows, and silence isn't a yes there.
  const allIn =
    campaign?.state !== 'FORMING' && roster.length > 0 && roster.every(row => row.intent === 'in')

  return {
    content,
    components: closed ? [] : [dayOfButtons(session.id, { hellYeah: !allIn })],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}

export const HELL_YEAH = 'Hell yeah'
export const CANT_MAKE_IT = 'I can’t make it'

function dayOfButtons(
  sessionId: string,
  { hellYeah }: { hellYeah: boolean }
): Record<string, unknown> {
  return {
    type: ComponentType.ACTION_ROW,
    components: [
      ...(hellYeah ? [button(HELL_YEAH, sessionId, 'in', ButtonStyle.SUCCESS)] : []),
      button(CANT_MAKE_IT, sessionId, 'out', ButtonStyle.DANGER)
    ]
  }
}

/**
 * Whether tonight is off, and why. Called off outright, or — under the veto rule
 * — a roster member is out, which moves the evening to a date poll. Tonight is
 * off either way, and that is what the reminder is about.
 */
function calledOff(verdict: Quorum): 'cancelled' | 'veto' | null {
  if (verdict.state === 'CANCELLED') return 'cancelled'
  if (verdict.rule === 'unanimous' && !verdict.met) return 'veto'
  return null
}

/** The five buttons, in one row — Discord allows five, which is exactly enough. */
export function buttons(sessionId: string): Record<string, unknown> {
  return {
    type: ComponentType.ACTION_ROW,
    components: [
      button('In', sessionId, 'in', ButtonStyle.SUCCESS),
      button('Out', sessionId, 'out', ButtonStyle.DANGER),
      button('Maybe', sessionId, 'maybe', ButtonStyle.SECONDARY),
      button('Note', sessionId, 'note', ButtonStyle.SECONDARY),
      button('Refresh', sessionId, 'refresh', ButtonStyle.SECONDARY)
    ]
  }
}

function button(label: string, sessionId: string, arg: string, style: number) {
  return {
    type: ComponentType.BUTTON,
    style,
    label,
    custom_id: encodeCustomId({ action: 'attend', arg, target: sessionId })
  }
}

function heading(target: ProjectionTarget): string {
  const role = target.campaign?.discordRoleId
  const title = escapeMarkdown(sessionTitle(target))
  return role ? `<@&${role}> **${title}**` : `**${title}**`
}

/**
 * Discord renders `<t:…>` in each reader's own timezone, which is the only way
 * a single posted string is correct for everyone reading it.
 */
function when(startsAt: number, endsAt: number): string {
  return `<t:${startsAt}:F> → <t:${endsAt}:t>`
}

function name(row: AttendanceRow, detail: Detail): string {
  const who = escapeMarkdown(row.name)
  return detail.notes && row.note ? `${who} (${escapeMarkdown(row.note)})` : who
}

function unix(at: Date): number {
  return Math.floor(at.getTime() / 1000)
}

/**
 * The confirmed notice. Short on purpose: the attendance post above it in the
 * thread carries the detail, and this exists to put the answer in front of
 * people who are not looking at a post they have already read.
 *
 * It carries no buttons. Every button in this repo sits on the thing it
 * concerns, and the thing this concerns is the attendance post.
 */
export function confirmedNotice(target: ProjectionTarget): MessagePayload {
  const { session, campaign } = target
  return {
    content: [
      `**It’s on.** ${escapeMarkdown(sessionTitle(target))}`,
      `<t:${session.startsAt}:F>${session.location ? ` — ${escapeMarkdown(session.location)}` : ''}`
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}

/**
 * The jeopardy notice. A new message in the thread, with its own as-of line,
 * posted when the clock found the session short a day out.
 *
 * It names who has not answered, because "we are two short" is a fact nobody can
 * act on and "we are two short and it is these three who have not said" is a
 * fact three people can. It mentions the roster role so the people who can fix it
 * see it, and it names the GM because the decision is theirs.
 *
 * Phase 4 gives it a *Suggest another day* button. Until then it says who to
 * talk to, which is the honest version of the same thing.
 */
export function jeopardyNotice({
  target,
  rows,
  gm,
  quorum,
  asOf
}: {
  target: ProjectionTarget
  rows: AttendanceRow[]
  /** Whoever decides: the table's GM, if it has one. */
  gm: { userId: PersonId; discordId: DiscordId | null } | undefined
  /** The verdict, so the notice says which rule found the session short. */
  quorum: Quorum
  asOf: Date
}): MessagePayload {
  const { session, campaign } = target
  const silent = rows.filter(row => row.intent === null)

  /**
   * **Who to chase, and it is not the same people under the two rules.**
   *
   * Under a quorum the answer is the silence: those are the people whose click
   * could still clear the bar, so the notice names them and pings them.
   *
   * Under the veto rule silence is already a yes. Pinging everybody who has said
   * nothing would be waking the whole table to do nothing, about an evening that
   * is not in doubt for any of them — so nobody is mentioned but the GM, who is
   * the one with something to do. The people who cannot make it are *named* and
   * not mentioned: the notice exists to move a date, not to put anybody on the
   * spot for having a Tuesday.
   */
  const veto = quorum.rule === 'unanimous'
  // Somebody without Discord can't be mentioned: they're named, and reached
  // through Kith.town instead.
  const chased = veto ? [] : silent.flatMap(row => row.discordId ?? [])

  const lines = veto
    ? [
        `**This one has to move.** ${escapeMarkdown(sessionTitle(target))}`,
        `<t:${session.startsAt}:F>: ${outNames(rows, quorum)} can’t make it.`
      ]
    : [
        `**Is this one happening?** ${escapeMarkdown(sessionTitle(target))}`,
        `<t:${session.startsAt}:F> — ${tallyPhrase(quorum)}.`
      ]

  if (!veto && silent.length > 0) {
    lines.push(
      '',
      `Not heard from: ${silent.map(row => mention(row.discordId, row.name)).join(', ')}`
    )
  }

  lines.push(
    '',
    gm
      ? `${mention(gm.discordId, rows.find(row => row.userId === gm.userId)?.name ?? 'The GM')} decides whether it runs. Answering on the post above is what changes it.`
      : 'Whoever is running it decides. Answering on the post above is what changes it.',
    `-# As of <t:${Math.floor(asOf.getTime() / 1000)}:R>.`
  )

  return {
    content: lines.join('\n'),
    // The same mint the attendance post uses. Phase 3 said this notice would
    // gain the button "until then it says who to talk to"; this is then.
    components: [suggestRow(session.id)],
    // The roster, and the people named. Nothing else — a notice that could fire
    // @everyone because somebody's display name looked like one is a notice
    // nobody trusts.
    allowed_mentions: {
      parse: [],
      roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [],
      // Deduplicated: a GM who has not answered is in both lists, and Discord
      // caps this at 100 ids — a list that repeats people runs out sooner than
      // the number of people in it suggests.
      users: [...new Set([...chased, ...(gm?.discordId ? [gm.discordId] : [])])]
    }
  }
}

/** Who vetoed it, by display name — the ids are in `quorum.vetoes`. */
function outNames(rows: AttendanceRow[], quorum: Quorum): string {
  const out = new Set(quorum.vetoes)
  const names = rows.filter(row => out.has(row.userId)).map(row => escapeMarkdown(row.name))
  // A veto with no row to name it cannot happen — the ids come from these rows —
  // but a notice that renders an empty list is worse than one that counts.
  if (names.length === 0) return `${out.size} of ${quorum.roster}`
  return names.join(', ')
}

/**
 * The tally, which needs a bar to read against. `required` is null only when
 * nobody set one, and `checkJeopardy` answers `no-quorum-set` rather than
 * `in-jeopardy` in that case — so this is unreachable rather than impossible, and
 * it says the true thing instead of printing "of null".
 */
function tallyPhrase(quorum: Quorum): string {
  const { saidIn, required } = quorum
  return required === null ? `${saidIn} in` : `${saidIn} of ${required} in`
}

/**
 * The nudge, as a DM. It carries no buttons, because a DM is not the attendance
 * post and every button in this repo sits on the thing it concerns — so it says
 * where to answer instead, and the link takes them there.
 */
export function remindDm(
  target: ProjectionTarget,
  hours: number,
  rule: RuleKind = 'quorum'
): MessagePayload {
  const { session, campaign } = target
  const where =
    campaign?.discordChannelId && session.discordMessageId
      ? `https://discord.com/channels/${GUILD_PLACEHOLDER}/${session.threadId ?? campaign.discordChannelId}/${session.discordMessageId}`
      : undefined

  return {
    content: [
      `**${escapeMarkdown(sessionTitle(target))}** — ${inWords(hours)}.`,
      `<t:${session.startsAt}:F>. ${nudge(rule)}`,
      ...(where ? [where] : ['Answer on the attendance post.'])
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: [] }
  }
}

/**
 * What the nudge is actually asking for, which is not the same thing under the
 * two rules.
 *
 * Under a quorum it is asking for an answer: the tally cannot clear a bar without
 * one, and somebody who has said nothing is a gap in it.
 *
 * Under the veto rule it is asking for *nothing*, and saying so is the point. They
 * are already counted in; the reminder exists because this is their last easy
 * chance to say they cannot make it, and telling somebody they "have not said" when
 * the rule already took their silence as yes is telling them to do something that
 * has no effect. It is also the sentence most likely to make a table start
 * answering a post it never had to answer.
 *
 * "Only an **Out** takes you off it" rather than "silence counts as coming",
 * because this reaches the people who clicked **Maybe** as well as the ones who
 * said nothing — and a maybe-clicker told that silence counts is being answered
 * about somebody else. Both are down as in; one sentence is true of both.
 *
 * Which rule it is is decided **per recipient** and not per session. Only a
 * roster member's `out` is a veto, so somebody who answered and has since left
 * the table would otherwise be told to press a button that writes nothing, moves
 * nothing and opens no poll.
 */
export function nudge(rule: RuleKind): string {
  return rule === 'unanimous'
    ? 'You’re down as **in**. Only an **Out** takes you off it.'
    : 'You haven’t said whether you’re coming.'
}

/**
 * The same nudge for everybody Kith could not DM, as one message in the thread.
 * One message and not one each: the thread is shared, so three separate mentions
 * of three people is three notifications for all of them.
 */
export function remindInThread(
  target: ProjectionTarget,
  hours: number,
  discordIds: DiscordId[],
  rule: RuleKind = 'quorum'
): MessagePayload {
  return {
    content: [
      `${discordIds.map(id => mention(id)).join(' ')} — ${inWords(hours)}.`,
      `**${escapeMarkdown(sessionTitle(target))}**, <t:${target.session.startsAt}:F>.`,
      rule === 'unanimous'
        ? 'You’re down as in. Only answer on the post above if you can’t make it.'
        : 'Answering on the post above is what changes it.'
    ].join('\n'),
    components: [],
    allowed_mentions: { parse: [], roles: [], users: [...new Set(discordIds)] }
  }
}

/**
 * Discord needs a guild id in a message link and the renderer is pure, so the
 * link is built with a placeholder Discord accepts: `@me` resolves to whatever
 * guild the channel is in when somebody clicks it.
 */
const GUILD_PLACEHOLDER = '@me'

export function inWords(hours: number): string {
  if (hours >= 48) return `in ${Math.round(hours / 24)} days`
  if (hours >= 24) return 'tomorrow'
  if (hours === 1) return 'in an hour'
  return `in ${hours} hours`
}

/**
 * "It's off." One new message in the session's thread.
 *
 * Never an edit of the attendance post. That post renders from D1, so the next
 * click on it shows the new state on its own — and under send-only there is no
 * rewriting it from outside anyway. This is what "anything changing from outside
 * posts a new notice" means for a cancellation.
 */
export function cancelledSessionNotice(target: ProjectionTarget): MessagePayload {
  const { session, campaign } = target
  return {
    content: [
      `**It’s off.** ${escapeMarkdown(sessionTitle(target))} isn’t happening.`,
      `It was <t:${session.startsAt}:F>${session.location ? `, ${escapeMarkdown(session.location)}` : ''}.`,
      '',
      '-# Its calendar entries are gone.'
    ].join('\n'),
    components: [],
    // The roster, because they were going to turn up. Nothing else can fire.
    allowed_mentions: { parse: [], roles: campaign?.discordRoleId ? [campaign.discordRoleId] : [] }
  }
}
