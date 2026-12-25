import type { CampaignEdit, CampaignPlan } from './api.ts'
import { lengthOf, regularHours, spanOf } from './components/HoursFields.tsx'

/** The form's fields as text, so an empty box can mean "not set". */
export interface Draft {
  name: string
  system: string
  day: string
  starts: string
  ends: string
  /** The zone the three above are picked in (`Hours`). */
  zone?: string
  intervalWeeks: string
  timezone: string
  quorum: string
  capacity: string
  maxSessions: string
  firstSessionNumber: string
  locationType: CampaignPlan['locationType']
  usualPlace: string
  discordChannelId: string
  discordRoleId: string
  discordVoiceChannelId: string
  staging: boolean
}

/** What each field is called where its change is named, beside Save. */
export const LABELS: Partial<Record<keyof Draft, string>> = {
  name: 'Name',
  system: 'Game system',
  intervalWeeks: 'How often it repeats',
  day: 'First session',
  starts: 'Start time',
  ends: 'End time',
  timezone: 'Time zone',
  locationType: 'Where it plays',
  usualPlace: 'Usual place',
  capacity: 'Seats',
  quorum: 'Needed to play',
  maxSessions: 'Sessions planned',
  firstSessionNumber: 'First session number',
  discordChannelId: 'Channel',
  discordRoleId: 'Role',
  discordVoiceChannelId: 'Voice channel',
  staging: 'Test campaign'
}

/** Said under its field, and read out with it. */
export const HINTS: Partial<Record<keyof Draft | 'visibility', string>> = {
  visibility: 'Your invite link works either way.',
  timezone: 'Reminders go out on its clock.',
  usualPlace: 'Players see it on their calendar. Strangers never do.',
  capacity: 'Empty means no limit.',
  quorum: 'Empty means everybody.',
  maxSessions: 'Empty means open-ended.',
  firstSessionNumber: 'The ones after it count up from there.'
}
export const WEEKS = [1, 2, 3, 4, 6, 8]
export const everyWeeks = (weeks: number) => (weeks === 1 ? 'Every week' : `Every ${weeks} weeks`)

export const HOURS = ['day', 'starts', 'ends', 'zone'] as const

const num = (n: number | null) => (n === null ? '' : String(n))

export const draftOf = (p: CampaignPlan): Draft => ({
  name: p.name,
  system: p.system ?? '',
  ...regularHours(p),
  intervalWeeks: num(p.cadence.intervalWeeks),
  timezone: p.timezone ?? '',
  quorum: num(p.quorum),
  capacity: num(p.capacity),
  maxSessions: num(p.maxSessions),
  firstSessionNumber: String(p.firstSessionNumber),
  locationType: p.locationType,
  usualPlace: p.usualPlace ?? '',
  discordChannelId: p.discordChannelId ?? '',
  discordRoleId: p.discordRoleId ?? '',
  discordVoiceChannelId: p.discordVoiceChannelId ?? '',
  staging: p.staging
})

const orNull = (text: string) => (text.trim() === '' ? null : Number(text))
const idOrNull = (text: string) => (text.trim() === '' ? null : text.trim())

/** The changed fields, as the API takes them. The cadence goes as a pair, since it is both halves or neither. */
export function editOf(draft: Draft, base: Draft, usualMinutes: number): CampaignEdit {
  const edit: CampaignEdit = {}
  const changed = (key: keyof Draft) => draft[key] !== base[key]
  if (changed('name')) edit.name = draft.name.trim()
  if (changed('system')) edit.system = idOrNull(draft.system)
  const repeats = draft.intervalWeeks !== ''
  if (
    (repeats && (changed('day') || changed('starts') || changed('ends'))) ||
    changed('intervalWeeks')
  ) {
    // One that doesn't repeat has no regular hours: what was picked for them goes with it.
    const span = repeats ? spanOf(draft) : null
    edit.recurrenceAnchor = span?.startsAt ?? null
    edit.intervalWeeks = orNull(draft.intervalWeeks)
    // Its own length from now on, but only once somebody picks one: until then it follows its game's.
    const was = base.starts && base.ends ? lengthOf(base) : usualMinutes
    if (span && lengthOf(draft) !== was) edit.durationMinutes = lengthOf(draft)
  }
  if (changed('timezone')) edit.timezone = idOrNull(draft.timezone)
  if (changed('quorum')) edit.quorum = orNull(draft.quorum)
  if (changed('capacity')) edit.capacity = orNull(draft.capacity)
  if (changed('maxSessions')) edit.maxSessions = orNull(draft.maxSessions)
  if (changed('firstSessionNumber'))
    edit.firstSessionNumber = Number(draft.firstSessionNumber || '0')
  if (changed('locationType')) edit.locationType = draft.locationType
  if (changed('usualPlace')) edit.usualPlace = idOrNull(draft.usualPlace)
  if (changed('discordChannelId')) edit.discordChannelId = idOrNull(draft.discordChannelId)
  if (changed('discordRoleId')) edit.discordRoleId = idOrNull(draft.discordRoleId)
  if (changed('discordVoiceChannelId'))
    edit.discordVoiceChannelId = idOrNull(draft.discordVoiceChannelId)
  if (changed('staging')) edit.staging = draft.staging
  return edit
}
