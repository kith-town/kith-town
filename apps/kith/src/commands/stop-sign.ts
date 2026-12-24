import { type AnyColumn, and, asc, eq, gt, inArray, isNull, or, type SQL, sql } from 'drizzle-orm'
import { placesOf } from '../campaigns/claims.ts'
import { HOME_CIRCLE } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { rememberUser } from '../db/users.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { escapeMarkdown } from '../discord/markdown.ts'
import { ephemeral, type Json, retiredPost, rewrite } from '../discord/replies.ts'
import { ButtonStyle, ComponentType, type Interaction } from '../discord/types.ts'
import { type Acting, whoActs } from '../discord/who-acts.ts'
import type { Env } from '../env.ts'
import { holdsRole } from '../hub/role-holder.ts'
import { type GameRef, gameNamed, pressStopSign, type StopSignOutcome } from '../hub/safety.ts'
import { gmsOf, isIn, liftStopSign, type StopNow, stopNow, tellSites } from '../hub/stop-now.ts'
import { canAct } from '../hub/visibility.ts'
import type { PersonId } from '../people.ts'
import { siteVisibility } from '../projection/staging.ts'
import { MAX_CHOICES } from './whos-in.ts'

/**
 * `/stop-sign`, and `/x-card`, the same tool by its other name: the stop sign,
 * pressed from Discord (Jrvs, Dec 23). It is the press the sites make
 * (`pressStopSign`), so it goes up on every page of the campaign, its alert names
 * nobody, and its GM alone is told who.
 *
 * It is for whoever may press it on Kith.town: the people in the campaign, and
 * anybody with its Discord role. Typing the command is the asking twice the red
 * button does, so it goes up at once, and the answer, which only they see, has a
 * button to take it down.
 */

/** Discord gives an answer three seconds. The press goes on without it. */
const ANSWER_MS = 2_300
/** How long a press waits to hear whether their last one is still up. */
const RECHECK_MS = 1_000
/** After this long, pressing it again is a new alert: a pause nobody ended may be last week's. */
const AGAIN_SECONDS = 10 * 60
const LIVE = ['FORMING', 'RUNNING', 'HIATUS'] as const
/** Discord's five rows of five. */
const MAX_BUTTONS = 25

type Keep = ((work: Promise<unknown>) => void) | undefined
/** What they called it, and are answered in: the campaign's alert has its own name for it (`namingOf`). */
type Said = 'press' | 'press-x'
const wordFor = (said: Said) => (said === 'press-x' ? 'X-Card' : 'Stop Sign')

const TELL_THEM = 'Please tell the others yourself, out loud or here.'

type Campaign = { id: string; name: string }
type Found = GameRef | { pick: Campaign[] } | 'none' | 'not-yours' | 'unsure'

/** Whether somebody may press this campaign's; undefined when Discord didn't say if they have its role. */
async function mayPress(
  env: Env,
  interaction: Interaction,
  person: PersonId,
  id: string
): Promise<boolean | undefined> {
  const row = await db(env)
    .select({ visibility: schema.campaigns.visibility, staging: schema.campaigns.staging })
    .from(schema.campaigns)
    .where(and(eq(schema.campaigns.id, id), isNull(schema.campaigns.offAt)))
    .get()
  if (!row) return false
  const game = await gameOf(env, id)
  // One hidden from its players is its GM's alone, as on the site.
  if (siteVisibility(row.visibility, row.staging) === 'organisers')
    return canAct(env, person, { circleId: game.circleId, campaignId: id })
  if (await isIn(env, game, person)) return true
  const { guild_id: guildId, member } = interaction
  const told = guildId && member ? { guildId, roles: member.roles } : undefined
  return holdsRole(env, id, person, { press: true, told })
}

const gameOf = async (env: Env, id: string): Promise<GameRef> => ({
  ...(await gameNamed(env, 'campaign', id)),
  id
})

/** As one list: D1 takes a hundred values a query, and somebody may have more roles. */
const oneOf = (column: AnyColumn, values: readonly string[]) =>
  sql`${column} IN (SELECT value FROM json_each(${JSON.stringify(values)}))`

/** The live campaigns, or with `over` also those concluded or off, whose channel may still be talked in. */
const listed = (env: Env, which: SQL | undefined, over = false): Promise<Campaign[]> =>
  db(env)
    .select({ id: schema.campaigns.id, name: schema.campaigns.name })
    .from(schema.campaigns)
    .where(
      over
        ? which
        : and(inArray(schema.campaigns.state, [...LIVE]), isNull(schema.campaigns.offAt), which)
    )
    .orderBy(asc(schema.campaigns.name), asc(schema.campaigns.id))
    .all()

/** Those of `campaigns` they may press, each once, and whether Discord left one unsaid. */
async function theirs(
  env: Env,
  interaction: Interaction,
  person: PersonId,
  campaigns: readonly Campaign[]
): Promise<{ may: Campaign[]; unsure: boolean }> {
  const each = [...new Map(campaigns.map(({ id, name }) => [id, { id, name }])).values()]
  const says = await Promise.all(each.map(({ id }) => mayPress(env, interaction, person, id)))
  return { may: each.filter((_, i) => says[i]), unsure: says.includes(undefined) }
}

/**
 * Every campaign that is theirs to press, whichever channel this is: those `isIn`
 * takes them for (the roster, a place in one still forming, a circle they own), and
 * those whose role they have in this server. Discord says nothing of their roles in
 * a DM, so somebody with a role alone presses it in the server.
 */
async function allTheirs(env: Env, interaction: Interaction, person: PersonId) {
  const { campaigns, campaignMembers, circles } = schema
  const places = await placesOf(env, person)
  const all = await listed(
    env,
    or(
      sql`${campaigns.id} IN (SELECT ${campaignMembers.campaignId} FROM ${campaignMembers}
        WHERE ${campaignMembers.userId} = ${person})`,
      sql`coalesce(${campaigns.circleId}, ${HOME_CIRCLE}) IN (SELECT ${circles.id} FROM ${circles}
        WHERE ${circles.ownerUserId} = ${person})`,
      oneOf(
        campaigns.id,
        places.map(({ campaignId }) => campaignId)
      ),
      oneOf(campaigns.discordRoleId, interaction.member?.roles ?? [])
    )
  )
  return theirs(env, interaction, person, all)
}

/**
 * Which campaign: the one named, else this channel's, else their only one. In
 * another campaign's channel their own is asked about first, so a press never
 * pauses a game other than the one in front of them unsaid.
 */
async function find(
  env: Env,
  interaction: Interaction,
  person: PersonId,
  named: string | undefined
): Promise<Found> {
  if (named) {
    const may = await mayPress(env, interaction, person, named)
    if (may) return gameOf(env, named)
    // Typed in full, and not picked from the list.
    const typed = named.trim().toLowerCase()
    const all = await allTheirs(env, interaction, person)
    const called = all.may.filter(({ name }) => name.trim().toLowerCase() === typed)
    const [only, another] = called
    if (only) return another ? { pick: called } : gameOf(env, only.id)
    return may === undefined || all.unsure ? 'unsure' : 'not-yours'
  }
  const channels = [interaction.channel_id, interaction.channel?.parent_id].filter(
    (id): id is string => typeof id === 'string' && id !== ''
  )
  const isHere = oneOf(schema.campaigns.discordChannelId, channels)
  const mineHere = await theirs(env, interaction, person, await listed(env, isHere))
  const [only, another] = mineHere.may
  if (only && !another) return gameOf(env, only.id)
  if (another) return { pick: mineHere.may }

  const all = await allTheirs(env, interaction, person)
  const [first, second] = all.may
  if (!first) return mineHere.unsure || all.unsure ? 'unsure' : 'none'
  if (second || (await listed(env, isHere, true)).length > 0) return { pick: all.may }
  return gameOf(env, first.id)
}

/** The autocomplete: every campaign whose stop sign is theirs to press, by name. */
export async function stopChoices(
  env: Env,
  interaction: Interaction,
  person: PersonId,
  needle: string
): Promise<{ name: string; value: string }[]> {
  const wanted = needle.trim().toLowerCase()
  const { may } = await allTheirs(env, interaction, person)
  return may
    .filter(({ name }) => name.toLowerCase().includes(wanted))
    .slice(0, MAX_CHOICES)
    .map(({ id, name }) => ({ name: name.slice(0, 100), value: id }))
}

export async function stopCommand(interaction: Interaction, env: Env, keep: Keep): Promise<Json> {
  const said: Said = interaction.data?.name === 'x-card' ? 'press-x' : 'press'
  const named = interaction.data?.options?.find(option => option.name === 'campaign')?.value
  const name = typeof named === 'string' ? named : undefined
  return inTime(isUp => press(interaction, env, said, name, isUp, keep), keep)
}

/** A button under an answer: a campaign picked, or the sign taken down. */
export async function handleStop(
  interaction: Interaction,
  env: Env,
  arg: string | undefined,
  target: string | undefined,
  keep: Keep
): Promise<Json> {
  if (!target) return retiredPost()
  if (arg === 'press' || arg === 'press-x')
    return inTime(isUp => press(interaction, env, arg, target, isUp, keep), keep)
  if (arg === 'lift' || arg === 'lift-x')
    return lift(interaction, env, target, arg === 'lift-x' ? 'press-x' : 'press', keep)
  return retiredPost()
}

/**
 * Told, once it is up, what to answer if its alert takes longer than Discord waits,
 * or fails; undefined if it turns out to be down.
 */
type IsUp = (answer: Json | undefined) => void

/**
 * The answer, or in time for Discord as much of it as is known: that it is up, or
 * that it may not be yet. What was started is finished either way.
 */
async function inTime(start: (isUp: IsUp) => Promise<Json>, keep: Keep): Promise<Json> {
  let up: Json | undefined
  const work = start(answer => {
    up = answer
  })
  const safe = work.catch((error: unknown) => {
    console.error('Stop Sign: a press from Discord failed', error)
    return (
      up ?? ephemeral(`**Something went wrong at Kith.town,** so it may not be up. ${TELL_THEM}`)
    )
  })
  if (!keep) return safe
  keep(safe)
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Json>(resolve => {
    timer = setTimeout(
      () =>
        resolve(
          up ??
            ephemeral(
              `**Kith.town is slow just now, so it may not be up.** If you see no alert in a moment, try again and name the campaign. ${TELL_THEM}`
            )
        ),
      ANSWER_MS
    )
  })
  return Promise.race([safe, late]).finally(() => clearTimeout(timer))
}

async function press(
  interaction: Interaction,
  env: Env,
  said: Said,
  named: string | undefined,
  isUp: IsUp,
  keep: Keep
): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral(`Kith.town couldn’t tell who asked. ${TELL_THEM}`)
  const found = await find(env, interaction, actor.id, named)
  if (found === 'none')
    return ephemeral(
      `You aren’t in a campaign on Kith.town, so nothing was paused. If you have a campaign’s role in Discord, use this in that server. ${TELL_THEM}`
    )
  if (found === 'not-yours')
    return ephemeral(
      `That isn’t a campaign you’re in, so nothing was paused. Pick one of yours from the list. ${TELL_THEM}`
    )
  if (found === 'unsure')
    return ephemeral(
      `Discord didn’t say whether you have the campaign’s role, so nothing was paused. Try again in a moment. ${TELL_THEM}`
    )
  if ('pick' in found) return askWhich(found.pick, said)
  return pressed(env, found, actor, said, isUp, keep)
}

/** Nothing is up yet: one press more says which game. */
function askWhich(campaigns: readonly Campaign[], said: Said): Json {
  const buttons = campaigns
    .slice(0, MAX_BUTTONS)
    .flatMap(({ id, name }) => button(name.slice(0, 80), said, id))
  const rows: Json[] = []
  for (let at = 0; at < buttons.length; at += 5) rows.push(row(...buttons.slice(at, at + 5)))
  const missing =
    buttons.length < campaigns.length
      ? ' If yours isn’t here, name it as you type the command.'
      : ''
  return ephemeral(
    `**Which game do you want to pause?** The ${wordFor(said)} isn’t up yet.${missing}`,
    rows
  )
}

/** Whether a press of theirs that is still up is from the last few minutes. */
async function justPressed(env: Env, game: GameRef, person: PersonId): Promise<boolean> {
  const { stopSigns } = schema
  const row = await db(env)
    .select({ id: stopSigns.id })
    .from(stopSigns)
    .where(
      and(
        eq(stopSigns.gameKind, game.kind),
        eq(stopSigns.gameId, game.id),
        eq(stopSigns.userId, person),
        isNull(stopSigns.liftedAt),
        gt(stopSigns.createdAt, Math.floor(Date.now() / 1000) - AGAIN_SECONDS)
      )
    )
    .get()
  return row !== undefined
}

/** Whether it was done in time. */
const within = (work: Promise<unknown>, ms: number): Promise<boolean> =>
  Promise.race([
    work.then(() => true),
    new Promise<boolean>(resolve => setTimeout(() => resolve(false), ms))
  ])

const SENDING = `Every open page shows it. Kith.town is still sending the alert. ${TELL_THEM}`

async function pressed(
  env: Env,
  game: GameRef,
  actor: Acting,
  said: Said,
  isUp: IsUp,
  keep: Keep
): Promise<Json> {
  // The press's row names them, so somebody Kith has never kept is kept from here.
  const person = await rememberUser(env, actor.user)
  const name = escapeMarkdown(game.name)
  // Theirs just went up: pressed again it would only alert everybody twice. Unless a game
  // site has taken it down with Kith.town yet to hear, which it says as it is told.
  const still = async () => {
    const now = await stopNow(env, game, person).catch(unread)
    if (!now?.mine || !(await justPressed(env, game, person).catch(unread))) return undefined
    return withResume(already, game, now, said)
  }
  const already = `🛑 **The ${wordFor(said)} is already up for ${name}.** If you see no alert from before, please tell the others yourself, out loud or here.`
  const before = await still()
  if (before) {
    isUp(before)
    // A site that hasn't answered by then may have taken it down: better alerted twice than not.
    const telling = tellSites(env, game)
    keep?.(telling)
    const after = (await within(telling, RECHECK_MS)) ? await still() : undefined
    if (after) return after
    isUp(undefined)
  }

  const gms = await gmsOf(env, game).catch(unread)
  const runs = gms?.includes(person)
  const says = (toldGm: boolean, where: string) => {
    const who = toldGm
      ? `Only the ${runs ? 'other GM' : 'GM'} is told it was you, and nobody will ask you why.`
      : runs
        ? 'The alert doesn’t say who pressed it.'
        : 'Nobody is told it was you, and nobody will ask you why.'
    return `🛑 **The ${wordFor(said)} is up for ${name}.** ${who}\n${where}`
  }
  const sent = await pressStopSign(env, game, person, {
    // A new press, however soon after their last: that one was looked for above.
    id: crypto.randomUUID(),
    up: async () => {
      const now = await stopNow(env, game, person).catch(unread)
      const tellsGm = gms === null || gms.some(gm => gm !== person)
      isUp(withResume(says(tellsGm, SENDING), game, now, said))
      await tellSites(env, game)
    }
  })
  // It is up now, whatever this comes to.
  const now = await stopNow(env, game, person).catch(unread)
  return withResume(says(sent.toldGm, told(sent)), game, now, said)
}

/** The answer, with a button to take down the pause it is about where that is theirs to. */
function withResume(content: string, game: GameRef, now: StopNow | null, said: Said): Json {
  if (!now?.mayLift) return ephemeral(content)
  const target = `${game.id}:${now.at}:${markOf(now)}`
  const down = button('Resume play', said === 'press-x' ? 'lift-x' : 'lift', target)
  return down.length > 0
    ? ephemeral(content, [row(...down)])
    : ephemeral(`${content}\nResume play from its page on Kith.town.`)
}

/** Changes with every press, so a button knows of one made since it was shown. */
const markOf = ({ presses }: StopNow) => `${presses.length}-${presses.at(-1)?.slice(0, 8)}`

const unread = (error: unknown): null => {
  console.error('Stop Sign: up, but the rest of the answer failed', error)
  return null
}

/** Where it got to, and what is left for them to do. */
function told(sent: StopSignOutcome): string {
  const gm =
    sent.toldGm && !sent.gmReached
      ? ' It’s in the GM’s Kith.town inbox, but they may not look right away, so please tell them yourself.'
      : ''
  if (sent.posted) return `The campaign’s channel has been told, and so has every open page.${gm}`
  if (sent.unconfirmed)
    return `Every open page shows it. Kith.town sent the alert to the campaign’s channel but couldn’t confirm it went up.${gm}`
  if (sent.channel && !sent.postGaveUp)
    return `Every open page shows it. Kith.town couldn’t post in the campaign’s channel just now and will keep trying. ${TELL_THEM}${gm}`
  const why = sent.channel
    ? 'The alert didn’t reach Discord.'
    : 'The campaign has no Discord channel to tell.'
  return `Every open page shows it. ${why} ${TELL_THEM}${gm}`
}

/**
 * `target` is the campaign, when the pause began and its presses then: only that
 * pause, never a newer one, nor a press made since that they weren't shown.
 */
async function lift(
  interaction: Interaction,
  env: Env,
  target: string,
  said: Said,
  keep: Keep
): Promise<Json> {
  const actor = await whoActs(interaction, env)
  if (!actor) return ephemeral('Kith.town couldn’t tell who clicked that.')
  const [id = '', at, mark] = target.split(':')
  const game = await gameOf(env, id)
  const now = await stopNow(env, game, actor.id)
  // A button's text is whatever is sent: a campaign is named only to those in it.
  if (!now?.mine && !now?.mayLift && !(await mayPress(env, interaction, actor.id, id)))
    return ephemeral('That isn’t yours to take down.')
  if (now?.at !== Number(at))
    return rewrite(
      now
        ? `That pause is over, and the ${wordFor(said)} has gone up again since for ${escapeMarkdown(game.name)}. It’s still up.`
        : `That pause is already over for ${escapeMarkdown(game.name)}. Play on when you’re ready.`
    )
  const again = (still: StopNow) =>
    withResume(
      `🛑 **It has been pressed again since for ${escapeMarkdown(game.name)},** so it’s still up. Resume play only once that is settled too.`,
      game,
      still,
      said
    )
  if (now.mayLift && markOf(now) !== mark) return again(now)
  if (!(await liftStopSign(env, game, actor.id, now.presses)))
    return ephemeral(
      'Somebody else has pressed it too, or it’s theirs, so it’s the GM’s to take down now.'
    )
  const telling = tellSites(env, game)
  if (keep) keep(telling)
  else await telling
  // Pressed by somebody else as this one came down.
  const still = await stopNow(env, game, actor.id)
  if (still) return again(still)
  return rewrite(
    `The ${wordFor(said)} is down for ${escapeMarkdown(game.name)}. Play on when you’re ready.`
  )
}

/** One button, or none where the campaign's id is too long for Discord to carry back. */
function button(label: string, arg: string, target: string): Json[] {
  try {
    const custom_id = encodeCustomId({ action: 'stop', arg, target })
    return [{ type: ComponentType.BUTTON, style: ButtonStyle.SECONDARY, label, custom_id }]
  } catch {
    return []
  }
}

const row = (...components: Json[]): Json => ({ type: ComponentType.ACTION_ROW, components })
