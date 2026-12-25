import { inArray } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { chunks } from '../db/chunks.ts'
import { db, schema } from '../db/index.ts'
import type { AuditRow } from './audit.ts'
import { settingLabel } from './settings.ts'

/** What the rows name by id, as people know them. Whatever has gone since isn't in it. */
export interface Names {
  campaigns: ReadonlyMap<string, string>
  games: ReadonlyMap<string, string>
  sessions: ReadonlyMap<string, { name: string | null; campaignId: string | null }>
  people: ReadonlyMap<string, string>
}

type Detail = Record<string, unknown>
const record = (value: unknown): Detail =>
  value !== null && typeof value === 'object' ? (value as Detail) : {}
const words = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null

/** The campaign a row is of, where its target isn't one: `campaign:<id>:<slug>` of a page, or a link's own. */
function campaignOf(row: AuditRow): string | null {
  const detail = record(row.detail)
  if (row.targetType === 'campaign') return row.targetId
  if (row.targetType === 'page') return row.targetId.split(':')[1] ?? null
  if (row.targetType === 'link') return words(detail.targetId ?? record(detail.before).targetId)
  return null
}

/** The person a row is about, beside whoever did it. */
function personOf(row: AuditRow): string | null {
  const detail = record(row.detail)
  return words(detail.userId) ?? (row.targetType === 'user' ? row.targetId : null)
}

const STATE_WORDS: Readonly<Record<string, string>> = {
  RUNNING: 'started',
  HIATUS: 'paused',
  CONCLUDED: 'concluded'
}

/** What each field of a campaign is called on its Settings. One not here is counted as "its settings". */
const FIELDS: Readonly<Record<string, string>> = {
  name: 'name',
  gameId: 'game system',
  recurrenceAnchor: 'regular time',
  intervalWeeks: 'regular time',
  durationMinutes: 'regular time',
  timezone: 'time zone',
  quorum: 'players needed',
  capacity: 'seats',
  maxSessions: 'planned sessions',
  locationType: 'usual place',
  usualPlace: 'usual place',
  discordChannelId: 'Discord channel',
  discordRoleId: 'Discord role',
  discordVoiceChannelId: 'voice channel',
  backOn: 'return date',
  dayOfHour: 'reminders',
  playerDms: 'reminders'
}

/** "name", "name and seats", "name, seats and time zone". */
const list = (items: string[]): string =>
  items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`

function changedFields(after: Detail, of: string): string {
  const known = [...new Set(Object.keys(after).map(key => FIELDS[key] ?? null))]
  const named = known.filter(name => name !== null)
  return named.length === 0 || named.length < known.length || named.length > 3
    ? `the settings of ${of}`
    : `the ${list(named)} of ${of}`
}

/**
 * One change, as a person would tell it: "Ada can’t make The Rust Road, Session 5. It’s on hold."
 * An action with no words of its own still reads: "Morgan changed The Rust Road."
 */
export function changeLine(row: AuditRow, names: Names): string {
  const who = row.actorUserId === null ? 'Kith.town' : (row.actorName ?? 'Somebody')
  const detail = record(row.detail)
  const after = record(detail.after)
  const before = record(detail.before)
  const campaign = names.campaigns.get(campaignOf(row) ?? '') ?? 'a campaign'
  const session = names.sessions.get(row.targetId)
  const at = names.campaigns.get(session?.campaignId ?? '')
  const night = [at, session?.name].filter(Boolean).join(', ') || 'a session'
  const personId = personOf(row)
  const person = (personId && names.people.get(personId)) ?? 'somebody'
  // The actor goes with an account that is deleted; the row still says it was themselves.
  const self = (personId !== null && personId === row.actorUserId) || Boolean(detail.self)
  const game = names.games.get(row.targetId) ?? words(before.name) ?? words(after.name) ?? 'a game'
  const title = words(detail.title)

  switch (row.action) {
    case 'campaign.create':
      return `${who} made ${campaign}.`
    case 'campaign.pick':
      return `${who} linked ${campaign} to its game site.`
    case 'campaign.move':
      return row.targetType === 'circle'
        ? `${who} moved ${words(detail.name) ?? 'a campaign'} to another circle.`
        : `${who} moved ${campaign} to this circle.`
    case 'campaign.words':
    case 'campaign.media':
      if (String(detail.changed) === 'system')
        return `${who} changed the game system of ${campaign}.`
      return `${who} changed what the page of ${campaign} says.`
    case 'campaign.conduct':
      return words(detail.after)
        ? `${who} wrote a code of conduct for ${campaign}.`
        : `${who} took the code of conduct off ${campaign}.`
    case 'campaign.listing':
      return 'visibility' in after
        ? `${who} changed who can see ${campaign}.`
        : `${who} changed how ${campaign} is listed.`
    case 'campaign.update':
      if (Object.keys(after).join() === 'acceptingSignups')
        return `${who} ${after.acceptingSignups ? 'opened' : 'closed'} sign-ups for ${campaign}.`
      return `${who} changed ${changedFields(after, campaign)}.`
    case 'campaign.transition': {
      const to = STATE_WORDS[String(detail.after)]
      if (detail.after === 'HIATUS') return `${who} put ${campaign} on a break.`
      if (detail.after === 'RUNNING' && detail.before === 'HIATUS')
        return `${who} put ${campaign} back on after a break.`
      return to ? `${who} ${to} ${campaign}.` : `${who} changed ${campaign}.`
    }
    case 'member.add':
      return self ? `${who} joined ${campaign}.` : `${who} added ${person} to ${campaign}.`
    case 'member.remove':
      return self ? `${who} left ${campaign}.` : `${who} took ${person} out of ${campaign}.`
    case 'member.character':
      return self
        ? `${who} changed their character in ${campaign}.`
        : `${who} changed ${person}’s character in ${campaign}.`
    case 'member.update': {
      if (after.role !== undefined && after.role !== before.role)
        return `${who} made ${self ? 'themselves' : person} a ${after.role === 'gm' ? 'GM' : 'player'} in ${campaign}.`
      if (after.ghost !== undefined && Boolean(after.ghost) !== Boolean(before.ghost))
        return after.ghost
          ? `${who} made ${person} a ghost in ${campaign}.`
          : `${who} brought ${person} back to ${campaign}.`
      return `${who} changed ${self ? 'their' : `${person}’s`} character in ${campaign}.`
    }
    case 'ask.let-in':
      return `${who} let ${person} into ${campaign}.`
    case 'ask.decline':
      return `${who} told ${person} not this time for ${campaign}.`
    case 'campaign.no-date':
      return `${who} isn’t looking for a first date for ${campaign} yet.`
    case 'invite.mint':
      return `${who} made an invite link for ${campaign}.`
    case 'invite.reset':
      return `${who} made a new invite link for ${campaign}. The old one stopped working.`
    case 'link.add':
      return `${who} added a link to ${campaign}.`
    case 'link.remove':
      return `${who} took a link off ${campaign}.`
    case 'page.put':
      return `${who} saved ${title ? `the page “${title}”` : 'a page'} of ${campaign}.`
    case 'page.media':
      return `${who} added a picture to the wiki of ${campaign}.`
    case 'page.remove':
      return `${who} deleted ${title ? `the page “${title}”` : 'a page'} of ${campaign}.`
    case 'survey.send':
      return `${who} sent ${title ? `the survey “${title}”` : 'a survey'} to ${campaign}.`
    case 'survey.close':
      return `${who} closed a survey in ${campaign}.`
    case 'session.add':
      return `${who} added ${night}.`
    case 'session.move':
      return `${who} changed when or where ${night} is.`
    case 'session.note':
      return words(detail.after)
        ? `${who} wrote a note on ${night}.`
        : `${who} took the note off ${night}.`
    case 'session.title':
      return `${who} named ${night}.`
    case 'session.lock':
      return `${who} locked the date of ${night}.`
    case 'session.unlock':
      return `${who} unlocked the date of ${night}.`
    case 'session.cancel':
      return `${who} called off ${night}.`
    case 'session.cancel-after':
      return `${who} said ${night} never happened.`
    case 'session.restore':
      return `${who} put ${night} back on.`
    case 'session.play-without':
      return `${who} decided to play ${night} without whoever is out.`
    case 'session.veto':
      return `${who} can’t make ${night}. It’s on hold.`
    case 'session.confirm':
      return `${night} has the players it needs, so it’s on.`
    case 'session.reschedule-chosen':
      return `${who} asked for another date for ${night}.`
    case 'session.no-recap':
      return `${who} said there’s no recap of ${night}.`
    case 'game.create':
      return `${who} added the game ${game}.`
    case 'game.update':
    case 'game.catalog':
      return `${who} changed the game ${game}.`
    case 'game.delete':
      return `${who} deleted the game ${game}.`
    case 'circle.create':
      return `${who} started this circle.`
    case 'circle.connect':
      return `${who} connected a Discord server.`
    case 'circle.staging':
      return detail.after
        ? `${who} made this a test circle.`
        : `${who} made this circle a real one again.`
    case 'setting.update':
      return `${who} changed ${settingLabel(row.targetId)?.toLowerCase() ?? 'a setting'} in this circle’s settings.`
    case 'server.let-in':
      return `${who} let ${person} into the Discord server.`
    case 'server.turn-away':
      return `${who} turned ${person} away from the Discord server.`
  }
  // Something newer than this list: who and what, without the log's own words for it.
  const what: Readonly<Record<string, string>> = {
    campaign,
    session: night,
    page: `a page of ${campaign}`,
    link: `a link of ${campaign}`,
    game,
    circle: 'this circle'
  }
  return `${who} changed ${what[row.targetType] ?? 'something in this circle'}.`
}

/** Looks up everything a page of rows names. */
export async function namesIn(env: Env, rows: AuditRow[]): Promise<Names> {
  const d = db(env)
  const idsOf = (pick: (row: AuditRow) => string | null) =>
    chunks([...new Set(rows.map(pick).filter(id => id !== null))])
  const sessions = (
    await Promise.all(
      idsOf(row => (row.targetType === 'session' ? row.targetId : null)).map(ids =>
        d
          .select({
            id: schema.sessions.id,
            campaignId: schema.sessions.campaignId,
            number: schema.sessions.number,
            title: schema.sessions.title
          })
          .from(schema.sessions)
          .where(inArray(schema.sessions.id, ids))
          .all()
      )
    )
  ).flat()
  const campaignIds = new Set([
    ...rows.map(campaignOf).filter(id => id !== null),
    ...sessions.map(session => session.campaignId).filter(id => id !== null)
  ])
  const [campaigns, games, people] = await Promise.all([
    Promise.all(
      chunks([...campaignIds]).map(ids =>
        d
          .select({ id: schema.campaigns.id, name: schema.campaigns.name })
          .from(schema.campaigns)
          .where(inArray(schema.campaigns.id, ids))
          .all()
      )
    ),
    Promise.all(
      idsOf(row => (row.targetType === 'game' ? row.targetId : null)).map(ids =>
        d
          .select({ id: schema.games.id, name: schema.games.name })
          .from(schema.games)
          .where(inArray(schema.games.id, ids))
          .all()
      )
    ),
    Promise.all(
      idsOf(personOf).map(ids =>
        d
          .select({
            id: schema.users.id,
            username: schema.users.username,
            globalName: schema.users.globalName
          })
          .from(schema.users)
          .where(inArray(schema.users.id, ids as (typeof schema.users.$inferSelect.id)[]))
          .all()
      )
    )
  ])
  return {
    campaigns: new Map(campaigns.flat().map(row => [row.id, row.name])),
    games: new Map(games.flat().map(row => [row.id, row.name])),
    sessions: new Map(
      sessions.map(row => [
        row.id,
        {
          name: row.title ?? (row.number === null ? null : `Session ${row.number}`),
          campaignId: row.campaignId
        }
      ])
    ),
    people: new Map(
      people.flat().map(row => [String(row.id), row.globalName ?? row.username ?? 'somebody'])
    )
  }
}
