import type { PersonId } from '../people.ts'
import { and, asc, desc, eq, gte, inArray, isNull, notInArray, sql } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { GAME_WORD_LIMITS, gameWordsOf } from '../cms/game-words.ts'
import { HOME_CIRCLE } from '../circles/index.ts'
import { withoutLinks } from '../wiki-words.ts'
import { canAct } from '../hub/visibility.ts'
import { siteVisibility } from '../projection/staging.ts'
import { MAX_CHOICES } from './whos-in.ts'

/**
 * `/campaign`: a campaign's Kith card, summoned into the channel as a message
 * everybody there can read, the Discord form of the card the game sites show
 * at the top of a campaign's sidebar.
 *
 * Only somebody playing on the campaign's roster (a ghost is not) can summon
 * it, and it names nobody:
 * the card is the campaign, its next sessions and its channel. The last recap
 * is somebody's words about an evening, so it comes along only in the
 * campaign's own channel (or a thread off it), where the table already reads
 * its recaps. A campaign that isn't public posts its card only there too: its
 * name and dates are for the people it is shown to on Kith (`canSee`). One
 * kept to its GM (`organisers`) posts only for whoever runs it.
 *
 * Read from D1 when it is asked, like every other command. Unlike them it is
 * not ephemeral: putting the card in front of the table is the point.
 */
export interface CampaignCard {
  id: string
  name: string
  system: string | null
  tagline: string | null
  channelId: string | null
  /** The next few sessions, soonest first. */
  sessions: { startsAt: number; state: string }[]
  /** Only in the campaign's own channel (see above). */
  recap: { body: string; startsAt: number } | null
}

export type CardAnswer =
  | { kind: 'card'; card: CampaignCard }
  /** On more than one campaign, in a channel that is none of theirs. */
  | { kind: 'pick' }
  /** Named a campaign they are not on, or one that doesn't exist. */
  | { kind: 'not-yours' }
  /** On no campaign at all. */
  | { kind: 'none' }
  /** Not a public campaign, asked for outside its own channel. */
  | { kind: 'elsewhere' }

const COMING_UP = 3
const LIVE = ['FORMING', 'RUNNING', 'HIATUS'] as const

export async function campaignCard(
  env: Env,
  userId: PersonId,
  named: string | undefined,
  /** Where it was asked: the channel, and in a thread the channel it hangs off. */
  channels: readonly string[],
  asOf: Date
): Promise<CardAnswer> {
  const campaignId = await pick(env, userId, named, channels)
  if (typeof campaignId !== 'string') return campaignId

  const campaign = await db(env)
    .select()
    .from(schema.campaigns)
    .where(eq(schema.campaigns.id, campaignId))
    .get()
  if (!campaign) return { kind: 'not-yours' }
  // The table's own words, as the site's card reads them: its Settings win.
  const words = await gameWordsOf(env, campaign)
  const home = campaign.discordChannelId
  const ownChannel = home !== null && channels.includes(home)
  // A test campaign reads as GM-only, as everywhere on the site (src/projection/staging.ts).
  const visibility = siteVisibility(campaign.visibility, campaign.staging)
  if (visibility !== 'public' && !ownChannel) return { kind: 'elsewhere' }
  if (
    visibility === 'organisers' &&
    !(await canAct(env, userId, {
      circleId: campaign.circleId ?? HOME_CIRCLE,
      campaignId: campaign.id
    }))
  ) {
    return { kind: 'not-yours' }
  }

  const now = Math.floor(asOf.getTime() / 1000)
  const sessions = await db(env)
    .select({ startsAt: schema.sessions.startsAt, state: schema.sessions.state })
    .from(schema.sessions)
    .where(
      and(
        eq(schema.sessions.campaignId, campaign.id),
        gte(schema.sessions.startsAt, now),
        notInArray(schema.sessions.state, ['CANCELLED', 'PLAYED'])
      )
    )
    .orderBy(asc(schema.sessions.startsAt), asc(schema.sessions.id))
    .limit(COMING_UP)
    .all()

  const recap = ownChannel
    ? ((await db(env)
        .select({ body: schema.sessionLogs.body, startsAt: schema.sessions.startsAt })
        .from(schema.sessionLogs)
        .innerJoin(schema.sessions, eq(schema.sessions.id, schema.sessionLogs.sessionId))
        .where(and(eq(schema.sessions.campaignId, campaign.id), eq(schema.sessionLogs.byPlayer, 0)))
        .orderBy(desc(schema.sessionLogs.createdAt), desc(schema.sessionLogs.id))
        .get()) ?? null)
    : null

  return {
    kind: 'card',
    card: {
      id: campaign.id,
      name: campaign.name,
      system: words.system,
      tagline: words.tagline,
      channelId: home,
      sessions,
      recap: recap && { ...recap, body: withoutLinks(recap.body) }
    }
  }
}

/**
 * Which campaign: the one named, else the one whose channel this is, else the
 * caller's only one. Every road ends at the roster check, because the
 * autocomplete offering only their own campaigns is a convenience, not a guard.
 */
async function pick(
  env: Env,
  userId: PersonId,
  named: string | undefined,
  channels: readonly string[]
): Promise<string | CardAnswer> {
  const mine = await campaignsOf(env, userId)
  if (named) return mine.some(c => c.id === named) ? named : { kind: 'not-yours' }

  const here = mine.find(c => c.channelId !== null && channels.includes(c.channelId))
  if (here) return here.id
  if (mine.length === 1 && mine[0]) return mine[0].id
  return mine.length === 0 ? { kind: 'none' } : { kind: 'pick' }
}

async function campaignsOf(env: Env, userId: PersonId, needle = '', limit?: number) {
  return db(env)
    .select({
      id: schema.campaigns.id,
      name: schema.campaigns.name,
      channelId: schema.campaigns.discordChannelId
    })
    .from(schema.campaignMembers)
    .innerJoin(schema.campaigns, eq(schema.campaigns.id, schema.campaignMembers.campaignId))
    .where(
      and(
        eq(schema.campaignMembers.userId, userId),
        eq(schema.campaignMembers.ghost, 0),
        inArray(schema.campaigns.state, [...LIVE]),
        isNull(schema.campaigns.offAt),
        ...(needle
          ? [
              sql`lower(${schema.campaigns.name}) LIKE ${`%${needle.toLowerCase().replaceAll('%', '')}%`}`
            ]
          : [])
      )
    )
    .orderBy(asc(schema.campaigns.name), asc(schema.campaigns.id))
    .limit(limit ?? -1)
    .all()
}

/** The autocomplete: the caller's own live campaigns, by name. */
export async function campaignChoices(
  env: Env,
  userId: PersonId,
  needle: string
): Promise<{ name: string; value: string }[]> {
  const rows = await campaignsOf(env, userId, needle.trim(), MAX_CHOICES)
  return rows.map(c => ({ name: c.name.slice(0, 100), value: c.id }))
}

/** Longer than a skim, shorter than the recap's own post. */
const RECAP_CHARS = 400
/** Discord refuses a message over 2000 characters; the recap gives way first. */
const MESSAGE_CHARS = 2000
const NAME_CHARS = 100

/**
 * The card as a message. Every time is a Discord timestamp, so each reader sees
 * their own zone; every word a person wrote is escaped, never rendered as
 * Kith's own markdown.
 */
export function renderCampaignCard(card: CampaignCard, asOf: Date): string {
  const [next, ...then] = card.sessions
  const name = escapeText(oneLine(card.name).slice(0, NAME_CHARS))
  const head = [`## ${name}`]
  if (card.system) {
    head.push(`-# ${escapeText(oneLine(card.system).slice(0, GAME_WORD_LIMITS.system))}`)
  }
  if (card.tagline) {
    head.push(`*${escapeText(oneLine(card.tagline).slice(0, GAME_WORD_LIMITS.tagline))}*`)
  }

  const body = [
    next
      ? `**Next session** <t:${next.startsAt}:F> (<t:${next.startsAt}:R>)${standing(next.state)}`
      : '**Next session** nothing on the calendar yet'
  ]
  if (then.length > 0) body.push(`**Then** ${then.map(s => `<t:${s.startsAt}:f>`).join(', ')}`)
  if (card.channelId) body.push(`**Channel** <#${card.channelId}>`)

  const foot = `-# From Kith.town, as of <t:${Math.floor(asOf.getTime() / 1000)}:t>.`
  const without = [...head, '', ...body, foot].join('\n')
  if (!card.recap) return without

  const recap = ['', `**Last recap** <t:${card.recap.startsAt}:d>`, ...quote(card.recap.body)]
  const withRecap = [...head, '', ...body, ...recap, foot].join('\n')
  return withRecap.length <= MESSAGE_CHARS ? withRecap : without
}

function standing(state: string): string {
  if (state === 'CONFIRMED') return ' · confirmed'
  if (state === 'JEOPARDY') return ' · in jeopardy'
  return ''
}

/**
 * `escapeMarkdown`'s set (backslash included), and brackets and `<` too: no
 * masked link, mention, channel or timestamp rides in on a card Kith signs.
 * One pass, so a backslash is escaped in the same breath as what follows it.
 */
function escapeText(text: string): string {
  return text.replace(/[*_`~|\\[\]()<]/g, '\\$&')
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * The recap as a quote. Each line is escaped, and so is a line's opening `#`,
 * `>`, `-` or `+`, and the `.` or `)` after a leading number, so nothing in
 * it can open a heading, a list or a code block, or carry a masked link, and
 * nothing it leaves open reaches the lines after it.
 */
function quote(body: string): string[] {
  const cut = body.length > RECAP_CHARS ? `${body.slice(0, RECAP_CHARS).trimEnd()}…` : body
  return cut
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '')
    .map(
      line =>
        `> ${escapeText(line)
          .replace(/^([#>\-+])/, '\\$1')
          .replace(/^(\d+)([.)])/, '$1\\$2')}`
    )
}
