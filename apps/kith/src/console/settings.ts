import type { PersonId } from '../people.ts'
import { and, eq } from 'drizzle-orm'
import type { Env } from '../env.ts'
import { db, schema } from '../db/index.ts'
import { FIRST_CIRCLE_ID, HOME_CIRCLE } from '../circles/index.ts'
import {
  SETTING_DEFAULTS,
  SETTING_KEYS,
  getSetting,
  isTimeZone,
  settingWrites
} from '../db/settings.ts'
import { currentPerson, ensureUser, getUser } from '../db/users.ts'
import { inviteEverybody } from '../hub/server-invite.ts'
import { DISCORD_ID_KEYS, claimedElsewhere } from '../circles/discord-ids.ts'

/**
 * The settings page: the keys, and only the keys.
 *
 * Every key here is one phases 0 through 3 already write and already read. This
 * adds validation and a form; it invents no key and no table. A key nothing
 * reads yet is schema ahead of the phase wearing a different costume, and does
 * not get a field.
 *
 * **The allow-list is the mechanism.** A settings page that writes whatever key
 * it is handed is a settings page that can seed a key the rest of the Worker
 * will never look at — an entry that looks like configuration, reads like
 * configuration, and does nothing, which is worse than no page at all. So an
 * unknown key is refused rather than stored, and the test says so.
 */
export class InvalidSetting extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidSetting'
  }
}

/** `channel`, `role` and `person` are Discord ids, picked from the circle's server on the page. */
export type SettingKind = 'text' | 'number' | 'list' | 'zone' | 'channel' | 'role' | 'person'

export interface SettingField {
  key: string
  label: string
  kind: SettingKind
  /** What it is for, in the words the key's own comment uses. */
  help: string
  /**
   * What changing it costs, where it costs something. Stated on the page and not
   * only in a commit message: a number that quietly stops being true is worse
   * than one nobody touched.
   */
  caveat?: string
  value: unknown
  /** The value used when nothing is written, so a blank field is not a mystery. */
  fallback: unknown
  /** For a number: the largest value that means anything. */
  max?: number
  /**
   * False for `discord.guild_id`. Re-pointing the guild from a web form is not a
   * setting, it is a migration — `scripts/adopt-ids.ts` owns it, and every id in
   * the database belongs to the guild it names.
   */
  writable: boolean
}

const FIELDS: Omit<SettingField, 'value' | 'fallback'>[] = [
  {
    key: SETTING_KEYS.guildId,
    label: 'Discord server',
    kind: 'text',
    help: 'The server this circle runs in.',
    caveat: 'It can’t be changed here: moving a circle to another server is done by hand.',
    writable: false
  },
  {
    key: SETTING_KEYS.schedulingChannelId,
    label: 'Scheduling channel',
    kind: 'channel',
    help: 'Where Kith.town posts anything that isn’t for one campaign’s own channel.',
    writable: true
  },
  {
    key: SETTING_KEYS.stagingChannelId,
    label: 'Test channel',
    kind: 'channel',
    help: 'Where a test campaign posts instead of the scheduling channel. Mark a campaign as a test on its Settings tab.',
    caveat: 'While it is blank, a test campaign’s posts wait. They never go to the real channel.',
    writable: true
  },
  {
    key: SETTING_KEYS.approvalsChannelId,
    label: 'Approvals channel',
    kind: 'channel',
    help: 'Where Kith.town says somebody asks to join a campaign, when it can’t DM its GM. Blank uses the test channel.',
    writable: true
  },
  {
    key: SETTING_KEYS.adminUserId,
    label: 'Admin',
    kind: 'person',
    help: 'Who Kith.town DMs about anything with no GM to go to. Everything about a campaign goes to its GM.',
    caveat: 'Blank posts those in the approvals channel instead.',
    writable: true
  },
  {
    key: SETTING_KEYS.inviteChannelId,
    label: 'Invite channel',
    kind: 'channel',
    help: 'The channel a new person’s invite opens on. Blank uses the scheduling channel.',
    caveat:
      'The bot needs the Create Invite permission here, or nobody who joins a campaign is invited, and Kith.town tells the admin.',
    writable: true
  },
  {
    key: SETTING_KEYS.timezone,
    label: 'Time zone',
    kind: 'zone',
    help: 'The time zone sessions repeat in and reminders go out in, for each campaign that hasn’t picked its own in its Settings.',
    caveat: 'Everybody still sees times in their own time zone. It moves no session already made.',
    writable: true
  },
  {
    key: SETTING_KEYS.horizonSessions,
    label: 'Sessions ahead',
    kind: 'number',
    help: 'How many upcoming sessions each campaign keeps on its agenda and calendar.',
    caveat:
      'Lowering it does not delete sessions already made; Kith.town adds no new ones until it catches up.',
    writable: true
  },
  {
    key: SETTING_KEYS.dayOfHour,
    label: 'Day-of reminder hour',
    kind: 'number',
    help: 'The hour (1 to 23, in the campaign’s time zone) a campaign’s reminder goes up in its channel on the day. A campaign can set its own on its Reminders tab.',
    max: 23,
    caveat: 'Reminders not yet sent move to the new hour.',
    writable: true
  },
  {
    key: SETTING_KEYS.jeopardyLeadHours,
    label: 'Still on? check',
    kind: 'number',
    help: 'How many hours before a session Kith.town asks whether it still runs.',
    writable: true
  },
  {
    key: SETTING_KEYS.reminderStepsHours,
    label: 'Reminders before a session',
    kind: 'list',
    help: 'How many hours before a session each reminder goes out, largest first.',
    caveat: 'Reminders already set keep their times.',
    writable: true
  },
  {
    key: SETTING_KEYS.pollWindowHours,
    label: 'Poll window',
    kind: 'number',
    help: 'How long a date poll takes answers for, in hours.',
    writable: true
  }
]

const BY_KEY = new Map(FIELDS.map(field => [field.key, field]))

/** One circle's settings: the console's are `HOME_CIRCLE`'s, the dashboard's each circle's own. */
export async function settingsView(
  env: Env,
  circleId: string = HOME_CIRCLE
): Promise<SettingField[]> {
  return Promise.all(
    FIELDS.map(async field => ({
      ...field,
      value: await getSetting(env, field.key, circleId),
      fallback: (SETTING_DEFAULTS as Record<string, unknown>)[field.key] ?? null
    }))
  )
}

/** Whom a person setting names: somebody Kith keeps, or a Discord id, picked in the server or pasted. */
async function personNamed(env: Env, label: string, named: string): Promise<PersonId> {
  const person = await currentPerson(env, named)
  if (!/^\d+$/.test(person) && !(await getUser(env, person)))
    throw new InvalidSetting(`${label} is somebody on Kith.town, or a Discord id`)
  return ensureUser(env, person)
}

/**
 * Write one key, with the old value and the new one in the same audit row.
 *
 * The old value is the point of the row. "Somebody changed the horizon" is not
 * an audit trail; "somebody changed the horizon from 4 to 1" is.
 *
 * `onlyIfUnset` writes neither when the key has a value, decided by SQLite in
 * the write itself: whoever asks may be going by an old reading.
 */
export async function putSetting(...args: Parameters<typeof writeSetting>): Promise<void> {
  await writeSetting(...args)
  const [env, key, , , circleId = HOME_CIRCLE] = args
  // Somewhere for an invite to open on at last: whoever still waits for one gets it.
  if (key === SETTING_KEYS.inviteChannelId || key === SETTING_KEYS.schedulingChannelId)
    await inviteEverybody(env, circleId)
}

async function writeSetting(
  env: Env,
  key: string,
  value: unknown,
  actor: PersonId,
  circleId: string = HOME_CIRCLE,
  { onlyIfUnset = false }: { onlyIfUnset?: boolean | undefined } = {}
): Promise<void> {
  const field = BY_KEY.get(key)
  if (!field) throw new InvalidSetting(`${key} is not a setting Kith.town reads`)
  if (!field.writable) {
    throw new InvalidSetting(
      `${field.label} can’t be changed here: moving a circle to another server is done by hand (scripts/adopt-ids.ts)`
    )
  }

  const given = parse(field, value)
  const parsed =
    field.kind === 'person' ? await personNamed(env, field.label, given as string) : given
  // A circle's channels and role are its own server's, never another circle's.
  if (DISCORD_ID_KEYS.has(key) && (await claimedElsewhere(env, circleId, [String(parsed)]))) {
    throw new InvalidSetting(
      `${field.label} is another circle’s: pick one in this circle’s own server`
    )
  }
  // Staging and scheduling are never one channel, or a test game's posts would be in front of everybody.
  const other =
    key === SETTING_KEYS.stagingChannelId
      ? SETTING_KEYS.schedulingChannelId
      : key === SETTING_KEYS.schedulingChannelId
        ? SETTING_KEYS.stagingChannelId
        : undefined
  if (other && (await getSetting(env, other, circleId)) === parsed) {
    throw new InvalidSetting(
      'The Staging channel and the scheduling channel must be different channels'
    )
  }
  if (onlyIfUnset) {
    const detail = JSON.stringify({ before: null, after: parsed, circleId })
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO circle_settings (circle_id, key, value) VALUES (?1, ?2, ?3)
         ON CONFLICT DO NOTHING`
      ).bind(circleId, key, JSON.stringify(parsed)),
      env.DB.prepare(
        `INSERT INTO audit_log (id, actor_user_id, action, target_type, target_id, detail)
         SELECT ?1, ?2, 'setting.update', 'setting', ?3, ?4 WHERE changes() = 1`
      ).bind(crypto.randomUUID(), actor, key, detail)
    ])
    return
  }
  const before = await getSetting(env, key, circleId)

  const d = db(env)
  await d.batch([
    ...settingWrites(env, key, parsed, circleId),
    d.insert(schema.auditLog).values({
      id: crypto.randomUUID(),
      actorUserId: actor,
      action: 'setting.update',
      targetType: 'setting',
      targetId: key,
      // The circle, because the key alone doesn't say whose (src/console/audit.ts).
      detail: { before: before ?? null, after: parsed, circleId }
    })
  ])
}

function parse(field: Omit<SettingField, 'value' | 'fallback'>, value: unknown): unknown {
  switch (field.kind) {
    case 'text':
    case 'channel':
    case 'role':
    case 'person': {
      if (typeof value !== 'string' || value.trim() === '') {
        throw new InvalidSetting(`${field.label} needs a value`)
      }
      return value.trim()
    }
    case 'number': {
      const n = typeof value === 'number' ? value : Number(value)
      if (!Number.isInteger(n) || n <= 0) {
        throw new InvalidSetting(`${field.label} is a whole number of one or more`)
      }
      if (field.max !== undefined && n > field.max) {
        throw new InvalidSetting(`${field.label} is at most ${field.max}`)
      }
      return n
    }
    case 'zone': {
      const zone = typeof value === 'string' ? value.trim() : ''
      if (!isTimeZone(zone))
        throw new InvalidSetting(`${zone || 'that'} is not a timezone this runtime knows`)
      return zone
    }
    case 'list': {
      const steps = Array.isArray(value)
        ? value.map(Number)
        : String(value)
            .split(/[,\s]+/)
            .filter(Boolean)
            .map(Number)
      if (steps.length === 0 || steps.some(step => !Number.isInteger(step) || step <= 0)) {
        throw new InvalidSetting(`${field.label} is a list of whole hours, each one or more`)
      }
      // Strictly descending, which is what "hours before the session" means:
      // 72, 24, 2. A ladder that is not ordered is one where the reminder
      // scheduler's "next step" is whichever row it happened to read first.
      for (let i = 1; i < steps.length; i++) {
        if ((steps[i] as number) >= (steps[i - 1] as number)) {
          throw new InvalidSetting(
            `${field.label} counts down to the session, so each step is fewer hours than the one before it`
          )
        }
      }
      return steps
    }
  }
}

/** For the tests: the first circle's stored row for one of its keys. */
export function settingRow(env: Env, key: string) {
  return db(env)
    .select()
    .from(schema.circleSettings)
    .where(
      and(eq(schema.circleSettings.circleId, FIRST_CIRCLE_ID), eq(schema.circleSettings.key, key))
    )
    .get()
}
