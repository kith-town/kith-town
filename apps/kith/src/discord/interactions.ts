import type { Env } from '../env.ts'
import { decodeCustomId, encodeCustomId } from './custom-id.ts'
import { deleteUserData, describeReceipt } from '../privacy/delete.ts'
import { CANT_MAKE_IT, HELL_YEAH, dayOfWindow, renderAttendancePost } from '../attendance/render.ts'
import { correctionPost } from '../attendance/register-post.ts'
import { registerRows, toggledPerson } from '../attendance/assume.ts'
import { isGm } from '../campaigns/roster.ts'
import { lacksPlaceNow } from '../hub/place.ts'
import { isAtTable, NO_PLACE } from '../campaigns/claims.ts'
import { cancelPlayed, takesIntent } from '../sessions/lifecycle.ts'
import { adminUser, runnerOf } from './admin-dm.ts'
import { loadProjectionTarget, sessionTitle, targetCircle } from '../projection/target.ts'
import { circleOfGuild } from '../circles/index.ts'
import { canAct } from '../hub/visibility.ts'
import { loginLink } from '../console/link.ts'
import { issueLoginToken } from '../console/cookies.ts'
import { mayRecap, writeRecap } from '../logs/recap.ts'
import {
  answerPoll,
  refreshPoll,
  applyOverride,
  openOverride,
  pickWinners
} from '../polls/respond.ts'
import { renderUpcoming, upcomingWithTotal } from '../commands/upcoming.ts'
import { MAX_CHOICES, renderWhosIn, sessionChoices, whosIn } from '../commands/whos-in.ts'
import { campaignCard, campaignChoices, renderCampaignCard } from '../commands/campaign-card.ts'
import { parseDates } from '../polls/parse-dates.ts'
import { openPoll } from '../polls/open.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import type { SmokeTally } from '../do/session-lock.ts'
import {
  ButtonStyle,
  ComponentType,
  InteractionResponseType,
  InteractionType,
  MessageFlags,
  TextInputStyle,
  type Interaction
} from './types.ts'
import { isStaging, schedulingChannel } from '../projection/staging.ts'
import { askPayload, decidersFor, letIn, requestOf, turnAway } from '../hub/server-door.ts'
import { rememberUser } from '../db/users.ts'
import { whoActs } from './who-acts.ts'
import { atDoor } from '../hub/door-key.ts'
import { decide, decisionPayload, decisionWords, parseGmArg } from '../sessions/gm-call.ts'

type Json = Record<string, unknown>

/** Where this Worker is answering from, so responses can link to its own pages. */
export interface InteractionContext {
  origin: string
}

function ephemeral(content: string, components: Json[] = []): Json {
  return {
    type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
    data: { content, flags: MessageFlags.EPHEMERAL, components }
  }
}

/** The one write to an existing message Kith makes: this interaction's own response. */
function rewrite(content: string, components: Json[] = []): Json {
  return { type: InteractionResponseType.UPDATE_MESSAGE, data: { content, components } }
}

function row(...buttons: Json[]): Json {
  return { type: ComponentType.ACTION_ROW, components: buttons }
}

function button(label: string, customId: string, style: number = ButtonStyle.SECONDARY): Json {
  return { type: ComponentType.BUTTON, style, label, custom_id: customId }
}

/**
 * Every interaction Discord can send us. The endpoint must handle all four of
 * COMMAND, AUTOCOMPLETE, MESSAGE_COMPONENT and MODAL_SUBMIT: autocomplete is
 * what lets /reschedule name an event.
 */
export async function handleInteraction(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext
): Promise<Json> {
  switch (interaction.type) {
    case InteractionType.PING:
      return { type: InteractionResponseType.PONG }

    case InteractionType.APPLICATION_COMMAND:
      return handleCommand(interaction, env, ctx)

    case InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE:
      return handleAutocomplete(interaction, env)

    case InteractionType.MESSAGE_COMPONENT:
      return handleComponent(interaction, env, ctx)

    case InteractionType.MODAL_SUBMIT:
      return handleModal(interaction, env)

    default:
      return ephemeral('Kith.town has no idea what to do with that.')
  }
}

async function handleCommand(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext
): Promise<Json> {
  switch (interaction.data?.name) {
    case 'upcoming':
      return upcoming(interaction, env)
    case 'reschedule':
      return reschedule(interaction, env)
    case 'whos-in':
      return whosInCommand(interaction, env)
    case 'campaign':
      return campaignCommand(interaction, env, ctx)
    case 'console':
      return console_(interaction, env, ctx)
    default:
      return ephemeral('Kith.town doesn’t know that one.')
  }
}

/**
 * The authoritative roster, for the named session or the caller's next one.
 *
 * Read from D1 at the moment it is asked and stamped with when that was — this
 * command exists because an attendance post is a snapshot, so it must not be one
 * itself. A session on a campaign the caller is not a member of is refused: the
 * autocomplete offering only their own campaigns is a convenience, not the check.
 */
async function whosInCommand(interaction: Interaction, env: Env): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who asked.')

  const asOf = new Date()
  const answer = await whosIn(env, actor.id, optionOf(interaction, 'event'), asOf)

  switch (answer) {
    case 'no-session':
      return ephemeral(
        'Nothing to show yet. Name a session, or wait till one of your campaigns has one on the calendar.'
      )
    case 'not-yours':
      return ephemeral('That session isn’t on a campaign you’re in.')
    default:
      return ephemeral(renderWhosIn(answer, asOf))
  }
}

/**
 * `/reschedule` — pick a session, then say which days might work instead.
 *
 * The command opens a modal rather than taking the dates as options, because a
 * command option is one line and a poll takes ten. Its `custom_id` is minted the
 * same way every other component id is and carries the session through the round
 * trip, which is the only thing that survives between the command and the
 * submission — Kith holds no interaction state.
 */
async function reschedule(interaction: Interaction, env: Env): Promise<Json> {
  const sessionId = optionOf(interaction, 'event')
  if (!sessionId) return ephemeral('Name the session you want to move.')

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who asked.')

  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return ephemeral('Kith.town doesn’t know that session.')

  // The autocomplete only ever offers the caller's own campaigns, and that is a
  // convenience rather than an access check — `/whos-in` says so in as many
  // words and checks the roster anyway. Session ids are `<slug>-s<n>`, so they
  // are guessable; without this, anybody could open a date poll on anybody's
  // session by typing its id. A one-off has no roster to be on.
  if (target.campaign && !(await isAtTable(env, target.campaign.id, actor.id))) {
    return ephemeral('That session isn’t on a campaign you’re in.')
  }

  return datesModal(sessionId, sessionTitle(target))
}

/**
 * **Suggest another day**, from the post it concerns.
 *
 * The same modal `/reschedule` opens, with the session already decided — so the
 * two entry points converge on one `MODAL_SUBMIT` path and one `openPoll`, and a
 * session that already has an open poll gets the same refusal from the same
 * constraint.
 *
 * The click itself writes nothing. Opening a modal is not opening a poll.
 */
async function handleSuggest(
  interaction: Interaction,
  env: Env,
  sessionId: string | undefined
): Promise<Json> {
  if (!sessionId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  // The same guard `/reschedule` has. This button sits on a post in a campaign's
  // own channel, which is close to an access check and is not one: a `custom_id`
  // is a string the client sends, and anybody who can read one post can send
  // another post's id.
  if (target.campaign && !(await isAtTable(env, target.campaign.id, actor.id))) {
    return ephemeral('That session isn’t on a campaign you’re in.')
  }

  return datesModal(sessionId, sessionTitle(target))
}

const DATES_INPUT = 'dates'

/**
 * One paragraph, one date per line. A modal takes five text inputs and a poll
 * takes ten dates, so five boxes would be both too few and too fiddly.
 */
function datesModal(sessionId: string, title: string): Json {
  return {
    type: InteractionResponseType.MODAL,
    data: {
      custom_id: encodeCustomId({ action: 'poll-open', target: sessionId }),
      title: `Another day for ${title}`.slice(0, 45),
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.TEXT_INPUT,
              custom_id: DATES_INPUT,
              style: TextInputStyle.PARAGRAPH,
              label: 'Which days might work? One per line.',
              placeholder: '2026-10-01 19:00\nThu 8 Oct 7pm\n15 Oct 19:00',
              max_length: 500,
              required: true
            }
          ]
        }
      ]
    }
  }
}

/**
 * The submission. On a clean parse the poll is written and posted; on a dirty
 * one **nothing is written** and the lines come back, so nobody retypes nine
 * good dates because of one bad one.
 */
async function openDatePoll(interaction: Interaction, env: Env, sessionId: string): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who submitted that.')

  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  // Checked again on the way back, not only on the way out. The modal's
  // `custom_id` is the only thing carried across the round trip, and it is a
  // string the client sends — so trusting that the modal was issued to a member
  // is trusting the caller with the guard.
  if (target.campaign && !(await isAtTable(env, target.campaign.id, actor.id))) {
    return ephemeral('That session isn’t on a campaign you’re in.')
  }

  const text =
    interaction.data?.components
      ?.flatMap(row => row.components)
      .find(input => input.custom_id === DATES_INPUT)?.value ?? ''

  const timeZone =
    (await getSetting<string>(env, SETTING_KEYS.timezone, targetCircle(target))) ?? 'Europe/London'
  const parsed = parseDates({
    text,
    timeZone,
    durationSeconds: target.session.endsAt - target.session.startsAt,
    now: new Date()
  })

  if (!parsed.ok) {
    return ephemeral(
      parsed.tooMany
        ? `That’s ${parsed.tooMany} dates, and a poll takes ten. Trim it and try again.`
        : [
            'Kith.town couldn’t make sense of these lines, so nothing changed:',
            ...parsed.unreadable.map(line => `- \`${line}\``),
            '',
            'Try `2026-10-01 19:00`, `Thu 8 Oct 7pm`, or `15 Oct 19:00`.'
          ].join('\n')
    )
  }

  const opened = await openPoll(env, {
    actor: actor.user,
    targetSessionId: sessionId,
    ...(target.session.campaignId ? { campaignId: target.session.campaignId } : {}),
    channelId:
      target.campaign?.discordChannelId ??
      (await schedulingChannel(env, isStaging(target), targetCircle(target))) ??
      undefined,
    dates: parsed.dates,
    now: new Date()
  })

  if (!opened.ok) {
    return ephemeral(
      opened.reason === 'already-open'
        ? 'There’s already a poll open for that session. Settle that one first.'
        : 'Kith.town has nowhere to post that: the campaign has no channel, and neither do the circle’s settings.'
    )
  }

  return ephemeral(
    `On it. ${parsed.dates.length} ${parsed.dates.length === 1 ? 'day is' : 'days are'} going up in the channel now.`
  )
}

/**
 * `/whos-in`'s `event` option was declared with `autocomplete: true` at cutover
 * and has answered `{ choices: [] }` ever since. It resolves against upcoming
 * sessions on the caller's own rosters, capped at Discord's 25 — one indexed
 * scan, because an autocomplete has three seconds.
 */
async function handleAutocomplete(interaction: Interaction, env: Env): Promise<Json> {
  const actor = await whoActs(interaction, env)
  const focused = interaction.data?.options?.find(option => option.focused)

  const needle = String(focused?.value ?? '')
  const choices = !actor
    ? []
    : focused?.name === 'event'
      ? await sessionChoices(env, actor.id, needle, new Date())
      : focused?.name === 'campaign'
        ? await campaignChoices(env, actor.id, needle)
        : []

  return {
    type: InteractionResponseType.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
    data: { choices: choices.slice(0, MAX_CHOICES) }
  }
}

/**
 * Whether the person clicking may run `circleId`, the circle of the row they
 * are acting on (`canAct`): its GM, the owner. With no row, the circle whose
 * server the command came from; a server Kith has no circle for has no GM.
 */
async function mayRunCircle(
  env: Env,
  interaction: Interaction,
  circleId?: string,
  campaignId?: string | null
): Promise<boolean> {
  const circle =
    circleId ??
    (interaction.guild_id ? (await circleOfGuild(env, interaction.guild_id))?.id : undefined)
  if (!circle) return false
  return canAct(env, (await whoActs(interaction, env))?.id, {
    circleId: circle,
    ...(campaignId ? { campaignId } : {})
  })
}

function optionOf(interaction: Interaction, name: string): string | undefined {
  const value = interaction.data?.options?.find(option => option.name === name)?.value
  return typeof value === 'string' && value !== '' ? value : undefined
}

/**
 * The agenda. Ephemeral, read from D1 at the moment it is asked, and ordered
 * across campaigns rather than grouped by them — one list is the point.
 *
 * It answers the caller and nobody else, so it needs no roster check beyond the
 * one the query already does: a person sees the sessions of the campaigns they
 * are a member of, which is exactly the set `campaign_members` describes.
 */
async function upcoming(interaction: Interaction, env: Env): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who asked.')

  const asOf = new Date()
  const { entries, total } = await upcomingWithTotal(env, actor.id, asOf)
  return ephemeral(renderUpcoming(entries, asOf, total))
}

/**
 * `/campaign`: the campaign's Kith card, posted for the whole channel to read
 * (src/commands/campaign-card.ts). Every refusal is ephemeral; only the card
 * itself is not. It pings nobody, whatever a recap or a name says.
 */
async function campaignCommand(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext
): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who asked.')

  const asOf = new Date()
  const answer = await campaignCard(
    env,
    actor.id,
    optionOf(interaction, 'campaign'),
    [interaction.channel_id, interaction.channel?.parent_id].filter(
      (id): id is string => typeof id === 'string' && id !== ''
    ),
    asOf
  )
  switch (answer.kind) {
    case 'none':
      return ephemeral('You aren’t on a campaign on Kith.town yet, so there’s no card to post.')
    case 'pick':
      return ephemeral('You’re on more than one campaign. Name the one to post.')
    case 'not-yours':
      return ephemeral('That isn’t a campaign you’re on.')
    case 'elsewhere':
      return ephemeral(
        'That campaign isn’t public, so its card only goes up in the campaign’s own channel.'
      )
    case 'card':
      return {
        type: InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE,
        data: {
          content: renderCampaignCard(answer.card, asOf),
          // No link in somebody's words unfurls under a card Kith signs.
          flags: MessageFlags.SUPPRESS_EMBEDS,
          allowed_mentions: { parse: [] },
          components: [
            row({
              type: ComponentType.BUTTON,
              style: ButtonStyle.LINK,
              label: 'Open on Kith.town',
              url: `${ctx.origin}/games/${encodeURIComponent(answer.card.id)}`
            })
          ]
        }
      }
  }
}

/**
 * A login link, and the two things Discord's terms require: the privacy policy
 * and a way out.
 *
 * The link is the same public sign-in the front page offers; the command is a
 * shortcut to it, not the only way in (see src/console/link.ts).
 *
 * The **Delete my data** button stays here as well as on the site's Account page
 * page: a way out somebody can reach from Discord without signing in to the
 * site first.
 */
async function console_(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext
): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who asked.')

  // Discord has just told Kith who this is, so the link signs them in without a
  // trip through Discord's authorize page. Only they see it (ephemeral), and it
  // runs out in ten minutes. The plain login link stays for a computer where
  // they would rather go through Discord's own page.
  const actorId = await rememberUser(env, actor.user)
  const token = await issueLoginToken(env, actorId, new Date())
  const signIn = `${ctx.origin}/console/login/discord?t=${encodeURIComponent(token)}`

  return ephemeral(
    [
      '**Sign in to Kith.town** with the button below. It’s good for ten minutes, and only for you.',
      '',
      `**Or through Discord’s own sign-in page** — <${loginLink(ctx.origin)}>`,
      `**What Kith.town knows about you** — <${ctx.origin}/privacy>`
    ].join('\n'),
    [
      row(
        {
          type: ComponentType.BUTTON,
          style: ButtonStyle.LINK,
          label: 'Sign in to Kith.town',
          url: signIn
        },
        button(
          'Delete my data',
          encodeCustomId({ action: 'privacy', arg: 'delete' }),
          ButtonStyle.DANGER
        )
      )
    ]
  )
}

/**
 * A click may rewrite the message it came from, as that interaction's own
 * response — the single exception to send-only. Nothing else ever edits a post.
 */
async function handleComponent(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext
): Promise<Json> {
  const id = decodeCustomId(interaction.data?.custom_id ?? '')

  // Unrecognised id: a Hermuz-era post, or one minted by an older schema.
  if (!id) return retiredPost()

  switch (id.action) {
    case 'attend':
      return handleAttend(interaction, env, id.arg, id.target)
    case 'attended':
      return handleAttended(interaction, env, id.arg, id.target)
    case 'correction':
      return handleCorrection(interaction, env, id.arg, id.target)
    case 'ping':
      return handlePing(interaction, env, id.target ?? 'default')
    case 'privacy':
      return handlePrivacy(interaction, env, ctx, id.arg)
    case 'poll':
      return handlePoll(interaction, env, id.arg, id.target)
    case 'recap':
      return handleRecap(interaction, env, id.target)
    case 'suggest':
      return handleSuggest(interaction, env, id.target)
    case 'gm':
      return handleGmCall(interaction, env, id.arg, id.target)
    case 'nogame':
      return handleNoGame(interaction, env, id.target)
    case 'door':
      return handleDoor(interaction, env, id.arg, id.target)
    default:
      return retiredPost()
  }
}

/**
 * Game was cancelled, on the "Who came?" DM: the evening Kith marked played
 * never ran. Whoever ran it (or Kith's admin) only. The DM is rewritten into
 * what was done, and its buttons go with it.
 */
async function handleNoGame(
  interaction: Interaction,
  env: Env,
  sessionId: string | undefined
): Promise<Json> {
  if (!sessionId) return retiredPost()
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  const runner = await runnerOf(env, { campaignId: target.session.campaignId })
  const allowed = actor.id === runner || actor.id === (await adminUser(env, targetCircle(target)))
  if (!allowed) return ephemeral('Only whoever ran the session can say it didn’t happen.')

  const actorId = await rememberUser(env, actor.user)
  const title = `**${sessionTitle(target)}**`
  switch (await cancelPlayed(env, sessionId, actorId)) {
    case 'cancelled':
      return rewrite(
        `${title} is marked as cancelled. Nobody’s down as having come, and its calendar entries are coming down.`
      )
    case 'already':
      return rewrite(`${title} is already marked as cancelled.`)
    case 'not-played':
      return ephemeral(
        'That session hasn’t been marked as played, so there’s nothing to undo. Call it off from its Session tab on the site.'
      )
    case 'no-session':
      return retiredPost()
  }
}

/**
 * Call it off / Find another date, on the DM the GM gets when somebody on the
 * roster can't make it (src/sessions/gm-call.ts). The GM alone answers it. The
 * click rewrites the DM into what was decided, and the buttons go with it.
 */
async function handleGmCall(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  sessionId: string | undefined
): Promise<Json> {
  const parsed = parseGmArg(arg)
  if (!sessionId || !parsed) return retiredPost()
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  // The cancel's audit row names them, and `audit_log` references `users`.
  const actorId = await rememberUser(env, actor.user)
  const result = await decide(env, { sessionId, ...parsed, actorId })
  // Somebody else tapping a GM's buttons (the channel fallback) leaves them be.
  if (result.outcome === 'not-gm') return ephemeral(decisionWords(undefined, result))
  const target = await loadProjectionTarget(env, sessionId)
  const payload = decisionPayload(target, result)
  return rewrite(payload.content, payload.components)
}

/**
 * Let them in / Not this time, on the approvals post for somebody who signed up
 * from the site and isn't in the server. Organisers only, read off the roles
 * Discord signed. The click rewrites the post into what was decided, rendered
 * from D1 (src/hub/server-door.ts), and the buttons go with it.
 */
async function handleDoor(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  target: string | undefined
): Promise<Json> {
  if (!target || (arg !== 'in' && arg !== 'no')) return retiredPost()
  // The person, and whose server's door: the first circle's on a post made before doors were per circle.
  const { userId, circleId } = await atDoor(env, target)
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')
  // An organiser of that circle in its server, or (in a DM, where Discord
  // sends no roles) the GM or host the ask was sent to.
  const allowed =
    (await mayRunCircle(env, interaction, circleId)) ||
    (await decidersFor(env, userId, circleId)).includes(actor.id)
  if (!allowed) return ephemeral('Only the circle’s GM or the game’s GM can answer this.')

  // Answered already, maybe by another GM whose DM had the same buttons. The
  // click shows what was decided rather than deciding again.
  // Kith letting somebody in as they signed up is not an answer: "Not this
  // time" on that post still turns them away.
  const standing = await requestOf(env, userId, circleId)
  const kithLetIn = standing?.state === 'approved' && standing.decidedBy === null && arg === 'no'
  if (standing && standing.state !== 'pending' && !kithLetIn) {
    const current = await askPayload(env, userId, circleId)
    if (current) return rewrite(current.content, current.components)
  }

  // Letting in makes one Discord call (the invite) inside the 3 seconds. If it
  // runs long and Discord says the interaction failed, a second click is safe:
  // an approved request with a live invite answers `unchanged`.
  // The audit row names them, and `audit_log` references `users`.
  const actorId = await rememberUser(env, actor.user)
  const decision =
    arg === 'in'
      ? await letIn(env, userId, circleId, actorId)
      : await turnAway(env, userId, circleId, actorId)
  if (decision.outcome === 'no-invite') return ephemeral(decision.reason)
  if (decision.outcome === 'no-such-request') return retiredPost()

  const payload = await askPayload(env, userId, circleId)
  if (!payload) return retiredPost()
  return rewrite(payload.content, payload.components)
}

/**
 * In / Out / Maybe / Refresh on an attendance post. The shape the smoke test
 * proved: serialise behind the session's lock, write to D1, re-render from what
 * was just written, and answer with UPDATE_MESSAGE so the click rewrites the
 * message it came from. The message itself is never read — a post is a
 * snapshot of D1, never a record of anything.
 */
async function handleAttend(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  sessionId: string | undefined
): Promise<Json> {
  if (!sessionId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  // The session is gone, so the post in front of them is about nothing.
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(sessionId))

  // A locked session has stopped taking answers, and a cancelled or played one
  // never will again. The post's buttons outlive all three — a post is never
  // edited — so this is where a late click is told what happened, ephemerally,
  // leaving the post exactly as it was. Refresh is never refused.
  const writing = arg === 'in' || arg === 'out' || arg === 'maybe' || arg === 'note'
  if (writing && !takesIntent(target.session)) {
    return ephemeral(intentClosed(target.session.state))
  }
  if (writing && (await lacksPlaceNow(env, target.campaign, actor.id))) return ephemeral(NO_PLACE)

  // The morning reminder's buttons are one row shared by the whole channel, so
  // the answer somebody already gave cannot vanish for them alone. Tapping it
  // again is the next best thing: a private word that it's already counted and
  // which button switches it, with the post left exactly as it was.
  if ((arg === 'in' || arg === 'out') && dayOfWindow({ target, asOf: new Date() })) {
    const mine = (await lock.readIntents(sessionId)).find(row => row.userId === actor.id)
    if (mine?.intent === arg) return ephemeral(alreadyAnswered(arg))
  }

  let rows: Awaited<ReturnType<typeof lock.readIntents>>
  switch (arg) {
    case 'in':
    case 'out':
    case 'maybe':
      rows = await lock.setIntent({ sessionId, actor: actor.user, intent: arg })
      break
    case 'refresh':
      rows = await lock.readIntents(sessionId)
      break
    case 'note': {
      // Prefilled with what is stored: the box comes back empty when the person
      // clears it, and an empty box means "clear it", so an unprefilled modal
      // would wipe a note just by being opened and submitted.
      const mine = (await lock.readIntents(sessionId)).find(row => row.userId === actor.id)
      return noteModal(sessionId, mine?.note ?? '')
    }
    default:
      return retiredPost()
  }

  // Re-read: the click may have been the one that crossed quorum, and the
  // session it confirmed is the session this response has to render. Rendering
  // the target we loaded a moment ago would show the crossing click everything
  // except the thing it just did.
  const settled = (await loadProjectionTarget(env, sessionId)) ?? target

  return {
    type: InteractionResponseType.UPDATE_MESSAGE,
    data: renderAttendancePost({ target: settled, rows, asOf: new Date() })
  }
}

/** A repeat tap on the morning reminder: what is counted, and how to change it. */
function alreadyAnswered(intent: 'in' | 'out'): string {
  return intent === 'in'
    ? `You’re already in. Tap **${CANT_MAKE_IT}** if that changes.`
    : `You’re already down as out. Tap **${HELL_YEAH}** if you can make it after all.`
}

/** Why the click did nothing, in the words that say what happened. */
function intentClosed(state: string): string {
  switch (state) {
    case 'LOCKED':
      return 'This session’s settled. Talk to whoever’s running it.'
    case 'CANCELLED':
      return 'This session was called off.'
    default:
      return 'This session has already been played.'
  }
}

/**
 * One toggle on the correction post. The organiser's alone: the register is what
 * flake memory reads, and a register anybody can edit is a register nobody can
 * rely on.
 *
 * Everyone else gets an ephemeral sentence rather than a silent no-op, because a
 * button that appears to do nothing reads as broken rather than as forbidden.
 */
async function handleAttended(
  interaction: Interaction,
  env: Env,
  named: string | undefined,
  sessionId: string | undefined
): Promise<Json> {
  if (!named || !sessionId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  const target = await loadProjectionTarget(env, sessionId)
  const userId = await toggledPerson(env, sessionId, named)
  if (!target || !userId) return retiredPost()

  // The campaign's GM answers this; a session with no campaign fails closed.
  const allowed = target.campaign ? await isGm(env, target.campaign.id, actor.id) : false
  if (!allowed) {
    return ephemeral('Only whoever ran the session can correct the register.')
  }

  const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(sessionId))
  await lock.toggleAttended({ sessionId, userId })

  // Rendered from what was just written, and returned as this click's own
  // response — the one rewrite send-only allows.
  return {
    type: InteractionResponseType.UPDATE_MESSAGE,
    data: correctionPost(target, await registerRows(env, sessionId), new Date())
  }
}

/**
 * Refresh on a correction post.
 *
 * No write, so no lock and no guard past `loadProjectionTarget` — it
 * is the same read-only re-render the attendance post's own Refresh is, and the
 * click came from the message it rewrites, which is the one rewrite send-only
 * allows.
 */
async function handleCorrection(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  sessionId: string | undefined
): Promise<Json> {
  if (arg !== 'refresh' || !sessionId) return retiredPost()

  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  return {
    type: InteractionResponseType.UPDATE_MESSAGE,
    data: correctionPost(target, await registerRows(env, sessionId), new Date())
  }
}

/**
 * Answering a date poll, and re-reading one.
 *
 * Discord sends the **complete** selection in `data.values` every time, so the
 * write behind this is a replacement rather than a toggle — and an empty
 * selection is a real answer, "none of these work", not a click that failed to
 * say anything.
 *
 * The response is `UPDATE_MESSAGE` rendering what was just written: the click is
 * the re-render. The message itself is never read.
 *
 * **Canonise**, **Apply** and the override select are the organiser's half. They
 * are refused ephemerally for everybody else: a player clicking Canonise on a
 * post the whole server can see must not change what everybody else is looking
 * at.
 */
async function handlePoll(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  pollId: string | undefined
): Promise<Json> {
  if (!pollId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  const values = interaction.data?.values ?? []
  const answer =
    arg === 'select'
      ? await answerPoll(env, pollId, actor.user, values)
      : arg === 'refresh'
        ? await refreshPoll(env, pollId, actor.id)
        : arg === 'canon'
          ? await openOverride(env, pollId, actor.id, interaction)
          : arg === 'pick'
            ? await pickWinners(env, pollId, actor.id, interaction, values)
            : arg === 'apply'
              ? await applyOverride(env, pollId, actor.id, interaction)
              : undefined

  // An id Kith minted but does not act on is the retired-post case, the same as
  // an id it never minted at all.
  if (!answer) return retiredPost()

  if (!answer.ok) {
    // Refusal is ephemeral and rewrites nothing. A player clicking Canonise on a
    // post the whole server can see must not change what everybody else is
    // looking at — and the same goes for a late answer: the post stays as it is.
    switch (answer.reason) {
      case 'refused':
        return ephemeral('Only the person who opened this poll, or a GM, can close it.')
      case 'not-at-table':
        return ephemeral(NO_PLACE)
      case 'closed':
        return ephemeral('This poll’s closed, so it’s not taking answers. Ask whoever opened it.')
      default:
        return retiredPost()
    }
  }

  return { type: InteractionResponseType.UPDATE_MESSAGE, data: answer.payload }
}

/**
 * Note opens a modal. Its id is minted the same way every other component id
 * is, so the submission that comes back minutes later is recognised — or, if it
 * comes back after a schema change, degrades to the retired-post response like
 * any other id Kith no longer understands.
 */
function noteModal(sessionId: string, current: string): Json {
  return {
    type: InteractionResponseType.MODAL,
    data: {
      custom_id: encodeCustomId({ action: 'attend-note', target: sessionId }),
      title: 'Add a note',
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.TEXT_INPUT,
              custom_id: NOTE_INPUT,
              style: TextInputStyle.SHORT,
              label: 'Anything the others should know?',
              placeholder: 'Running 30 late',
              value: current,
              max_length: 140,
              required: false
            }
          ]
        }
      ]
    }
  }
}

const NOTE_INPUT = 'note'

const RECAP_INPUT = 'recap'

/**
 * **Recap**, and the modal it opens.
 *
 * Not prefilled, unlike the note modal — and that is the difference worth
 * naming. A note is prefilled because an empty box there means "clear it". A
 * recap is appended and never replaced, so an empty box means nothing was
 * written and there is nothing to clear. Submitting twice is two recaps, and
 * that is correct.
 */
async function handleRecap(
  interaction: Interaction,
  env: Env,
  sessionId: string | undefined
): Promise<Json> {
  if (!sessionId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  // Asked before the modal opens, so somebody who may not write one is told so
  // rather than typing a recap into a box that will refuse it. It is asked
  // again on submit: a permission checked only at the first step of a
  // multi-step interaction is a permission not checked at all.
  const target = await loadProjectionTarget(env, sessionId)
  if (!target) return retiredPost()

  const may = await mayRecap(env, target.session.campaignId, sessionId, actor.id)
  if (may === 'no') return ephemeral('Only whoever ran it can write the recap.')

  return {
    type: InteractionResponseType.MODAL,
    data: {
      custom_id: encodeCustomId({ action: 'recap-body', target: sessionId }),
      title: 'Recap'.slice(0, 45),
      components: [
        {
          type: ComponentType.ACTION_ROW,
          components: [
            {
              type: ComponentType.TEXT_INPUT,
              custom_id: RECAP_INPUT,
              style: TextInputStyle.PARAGRAPH,
              label: 'What happened?',
              placeholder: 'They took the Wreck. Then the tide came in.',
              max_length: 4000,
              required: false
            }
          ]
        }
      ]
    }
  }
}

/**
 * The submit. Ephemeral, because the recap is a new message in the thread and
 * there is nothing for `UPDATE_MESSAGE` to rewrite — the correction post's
 * toggles are still everybody else's to use.
 */
async function submitRecap(
  interaction: Interaction,
  env: Env,
  sessionId: string | undefined
): Promise<Json> {
  if (!sessionId) return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who submitted that.')

  const body =
    interaction.data?.components
      ?.flatMap(row => row.components)
      .find(input => input.custom_id === RECAP_INPUT)?.value ?? ''

  const result = await writeRecap(env, { sessionId, authorId: actor.id, body })
  switch (result.outcome) {
    case 'written':
      return ephemeral('Done. It’ll be in the thread within a minute.')
    case 'nothing-written':
      return ephemeral('The box was empty, so nothing got saved.')
    case 'not-yours':
      return ephemeral('Only whoever ran it can write the recap.')
    default:
      return retiredPost()
  }
}

/**
 * A modal launched from a message component may answer with UPDATE_MESSAGE, so
 * the note lands and the post it came from rewrites itself — the same single
 * exception to send-only that a button click uses.
 */
async function handleModal(interaction: Interaction, env: Env): Promise<Json> {
  const id = decodeCustomId(interaction.data?.custom_id ?? '')
  if (!id || !id.target) return retiredPost()

  if (id.action === 'poll-open') return openDatePoll(interaction, env, id.target)
  if (id.action === 'recap-body') return submitRecap(interaction, env, id.target)
  if (id.action !== 'attend-note') return retiredPost()

  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who submitted that.')

  const target = await loadProjectionTarget(env, id.target)
  if (!target) return retiredPost()
  if (await lacksPlaceNow(env, target.campaign, actor.id)) return ephemeral(NO_PLACE)

  const note =
    interaction.data?.components
      ?.flatMap(row => row.components)
      .find(input => input.custom_id === NOTE_INPUT)?.value ?? ''

  const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(id.target))
  const rows = await lock.setNote({ sessionId: id.target, actor: actor.user, note })
  const settled = (await loadProjectionTarget(env, id.target)) ?? target

  return {
    type: InteractionResponseType.UPDATE_MESSAGE,
    data: renderAttendancePost({ target: settled, rows, asOf: new Date() })
  }
}

/**
 * The phase-0 exit criterion, and the shape every later button follows: route
 * through the session's Durable Object so concurrent clicks serialise, write to
 * D1, then render what was just written as this interaction's own response.
 *
 * The button survives the rewrite. A post is a snapshot, so it carries an
 * as-of line and stays clickable — which is also how the 15-minute interaction
 * token stops mattering: the next click is a fresh interaction.
 */
async function handlePing(interaction: Interaction, env: Env, target: string): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  const lock = env.SESSION_LOCK.get(env.SESSION_LOCK.idFromName(target))
  const tally = await lock.click(target, actor.user)

  return rewrite(renderTally(target, tally), [
    row(button('Ping', encodeCustomId({ action: 'ping', target }), ButtonStyle.PRIMARY))
  ])
}

function renderTally(target: string, tally: SmokeTally): string {
  const clicks = `${tally.clicks} ${tally.clicks === 1 ? 'click' : 'clicks'}`
  return [
    `**Smoke test — \`${target}\`**`,
    `${clicks}, last by ${tally.lastBy ?? 'someone'}.`,
    `-# As of ${tally.asOf ?? new Date().toISOString()}. Click again for a fresh reading.`
  ].join('\n')
}

async function handlePrivacy(
  interaction: Interaction,
  env: Env,
  ctx: InteractionContext,
  arg: string | undefined
): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')

  switch (arg) {
    case 'delete':
      return rewrite(
        [
          '**Delete everything Kith.town holds about you?**',
          '',
          'That’s your account, your attendance history and your calendar feed token,',
          'so your feed stops working right away. It doesn’t remove you from the server,',
          'and there’s no undo. It doesn’t delete your SalvageUnion.io or Duality.town account.',
          '',
          `What that covers: <${ctx.origin}/privacy>`
        ].join('\n'),
        [
          row(
            button(
              'Yes, delete it',
              encodeCustomId({ action: 'privacy', arg: 'confirm' }),
              ButtonStyle.DANGER
            ),
            button('Keep it', encodeCustomId({ action: 'privacy', arg: 'cancel' }))
          )
        ]
      )

    case 'confirm': {
      const receipt = await deleteUserData(env, actor.id)
      return rewrite(`**Done.** ${describeReceipt(receipt)}`)
    }

    case 'cancel':
      return rewrite('Nothing deleted. Carry on.')

    default:
      return retiredPost()
  }
}

function retiredPost(): Json {
  return ephemeral('This post is retired, so its buttons don’t do anything now. Try `/upcoming`.')
}
