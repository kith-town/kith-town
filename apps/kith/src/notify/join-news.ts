import { DM_NEVER } from './dm-choice.ts'
import { eq } from 'drizzle-orm'
import type { MessagePayload } from '../attendance/render.ts'
import {
  type Answered,
  type AskAnswer,
  type AskFacts,
  askById,
  askedOf,
  standsAt
} from '../campaigns/join-requests.ts'
import { circleOf } from '../circles/index.ts'
import { db, schema } from '../db/index.ts'
import { SETTING_KEYS, getSetting } from '../db/settings.ts'
import { discordOf } from '../db/users.ts'
import { dmOnce } from '../discord/admin-dm.ts'
import { encodeCustomId } from '../discord/custom-id.ts'
import { escapeMarkdown, quoted } from '../discord/markdown.ts'
import { ButtonStyle, ComponentType } from '../discord/types.ts'
import type { Env } from '../env.ts'
import { postOnce } from '../obs/tell-admin.ts'
import { type PersonId, mention } from '../people.ts'
import { emailClaimed, SITE } from './email-reminders.ts'

/**
 * What is said about somebody asking to join a campaign: to whoever answers it, and
 * to them once it is answered. Beside the Inbox, which says both without either.
 */
const pageOf = (campaignId: string) => `${SITE}/games/${encodeURIComponent(campaignId)}`

const plain = (content: string, components: Record<string, unknown>[] = []): MessagePayload => ({
  content,
  components,
  allowed_mentions: { parse: [], roles: [] }
})

/**
 * The ask as whoever answers it reads it, rendered from D1. The same render answers
 * the buttons, so a press rewrites the message into what was decided and takes them off.
 */
export async function askPayload(env: Env, facts: AskFacts): Promise<MessagePayload> {
  const { ask, campaign, handle } = facts
  const name = escapeMarkdown(facts.person.name)
  const lines = [
    `**${name}**${handle ? ` (@${escapeMarkdown(handle)})` : ''} asks to join **${escapeMarkdown(campaign.name)}**.`
  ]
  if (ask.state === 'pending') {
    if (ask.message) lines.push('', ...quoted(ask.message))
    const button = (label: string, arg: 'in' | 'no', style: number) => ({
      type: ComponentType.BUTTON,
      style,
      label,
      custom_id: encodeCustomId({ action: 'join', arg, target: ask.id })
    })
    return plain(lines.join('\n'), [
      {
        type: ComponentType.ACTION_ROW,
        components: [
          button('Let them in', 'in', ButtonStyle.SUCCESS),
          button('Not this time', 'no', ButtonStyle.DANGER)
        ]
      }
    ])
  }
  const by = ask.decidedBy ? ` ${await decider(env, ask.decidedBy)}` : ''
  if (ask.state === 'declined') lines.push('', `Not this time${by && `, said${by}`}.`)
  else if (ask.place === 'left-out') lines.push('', 'It started before a seat came up for them.')
  else
    lines.push(
      '',
      ask.place === 'waitlisted'
        ? `On the waitlist, because every seat is taken${by && `. Let in by${by}`}.`
        : `They’re in${by && `, let in by${by}`}.`
    )
  return plain(lines.join('\n'))
}

async function decider(env: Env, person: PersonId): Promise<string> {
  const row = await db(env)
    .select({ globalName: schema.users.globalName, username: schema.users.username })
    .from(schema.users)
    .where(eq(schema.users.id, person))
    .get()
  return mention(await discordOf(env, person), (row?.globalName ?? row?.username) || undefined)
}

/**
 * The job: DM whoever answers it, once each; with nobody to be reached by DM, the
 * circle's approvals channel (else Staging) is asked. Without a server it waits in the Inbox.
 */
export async function tellAsk(env: Env, askId: string): Promise<void> {
  const facts = await askById(env, askId)
  if (facts?.ask.state !== 'pending') return
  const circleId = circleOf(facts.campaign)
  if (!(await getSetting<string>(env, SETTING_KEYS.guildId, circleId))) return
  const payload = await askPayload(env, facts)
  const targetId = `join-ask:${askId}`
  let reached = false
  for (const to of await askedOf(env, facts)) {
    const sent = await dmOnce(env, { to, targetId, label: `ask:dm:${to}`, payload, circleId })
    if (sent.outcome !== 'closed') reached = true
  }
  if (reached) return
  const channelId =
    (await getSetting<string>(env, SETTING_KEYS.approvalsChannelId, circleId)) ??
    (await getSetting<string>(env, SETTING_KEYS.stagingChannelId, circleId))
  if (channelId) await postOnce(env, channelId, { targetId, label: 'ask', payload, circleId })
}

const PLACE_WORDS: Record<Answered, (name: string) => string> = {
  in: name => `You’re in ${name}.`,
  waitlisted: name =>
    `You’re on the waitlist for ${name}. Every seat is taken, so Kith.town tells you when one opens up.`,
  declined: name =>
    `Not this time: whoever runs ${name} can’t take you right now. An invite link from them still works.`,
  'left-out': name =>
    `${name} has started, and no seat came up for you. If one opens, whoever runs it can still invite you.`
}

const PLACE_SUBJECT: Record<Answered, (name: string) => string> = {
  in: name => `You’re in ${name}`,
  waitlisted: name => `You’re on the waitlist for ${name}`,
  declined: name => `Not this time for ${name}`,
  'left-out': name => `${name} started without a seat for you`
}

/** Without a place, it may not be theirs to see. */
const hasPage = (place: Answered) => place === 'in' || place === 'waitlisted'

type Told = { askId: string; place: Answered }

/** Still where the news says they are: a waitlist they are off by now, or that ended, is no news. */
async function stillThere(env: Env, { askId, place }: Told): Promise<AskFacts | undefined> {
  const facts = await askById(env, askId)
  if (!facts || facts.campaign.state === 'CONCLUDED') return undefined
  return standsAt(facts.ask, facts.campaign.state) === place ? facts : undefined
}

/** The job: DM somebody the answer, if they take the bot's DMs. */
export async function dmPlace(env: Env, told: Told): Promise<void> {
  const facts = await stillThere(env, told)
  if (!facts || facts.campaign.staging === 1) return
  const to = facts.ask.userId
  const user = await db(env)
    .select({ botDms: schema.users.botDms, dmState: schema.users.dmState })
    .from(schema.users)
    .where(eq(schema.users.id, to))
    .get()
  if (!user || user.botDms === DM_NEVER || user.dmState === 'closed') return
  const { campaign } = facts
  await dmOnce(env, {
    to,
    targetId: `join-ask:${told.askId}`,
    label: `place:${told.place}:${to}`,
    circleId: circleOf(campaign),
    payload: plain(
      `${PLACE_WORDS[told.place](`**${escapeMarkdown(campaign.name)}**`)}${hasPage(told.place) ? `\n${pageOf(campaign.id)}` : ''}`
    )
  })
}

const about = ({ ask, campaign }: AskFacts) => ({
  targetId: `join-ask:${ask.id}`,
  circleId: circleOf(campaign),
  staging: campaign.staging === 1
})

/** Somebody asks to join: to whoever answers it. */
export async function emailAsk(env: Env, askId: string, again: boolean): Promise<void> {
  const facts = await askById(env, askId)
  if (!env.EMAIL || facts?.ask.state !== 'pending') return
  const { ask, campaign, person } = facts
  let missed = 0
  for (const to of await askedOf(env, facts)) {
    const sent = await emailClaimed(
      env,
      about(facts),
      to,
      'ask',
      `${person.name} asks to join ${campaign.name}`,
      [
        `${person.name} asks to join ${campaign.name}.`,
        ...(ask.message ? [`They say: “${ask.message}”`] : []),
        'Let them in, or say not this time:',
        `${SITE}/inbox`
      ],
      again
    )
    if (sent === 'missed') missed++
  }
  if (missed > 0) throw new Error(`ask ${askId}: ${missed} not told yet`)
}

/** The answer, to the person who asked. */
export async function emailPlace(env: Env, told: Told, again: boolean): Promise<void> {
  const facts = env.EMAIL ? await stillThere(env, told) : undefined
  if (!facts) return
  const { campaign } = facts
  const words = PLACE_WORDS[told.place](campaign.name)
  const sent = await emailClaimed(
    env,
    about(facts),
    facts.ask.userId,
    `place:${told.place}`,
    PLACE_SUBJECT[told.place](campaign.name),
    hasPage(told.place) ? [words, pageOf(campaign.id)] : [words],
    again
  )
  if (sent === 'missed') throw new Error(`ask ${told.askId}: not told yet`)
}

/** What an answer says to whoever gave it, on the site. */
export const answerWords = (answer: AskAnswer, name: string): string => {
  switch (answer.outcome) {
    case 'let-in':
      return answer.place === 'in'
        ? `${name} is in.`
        : `Every seat is taken, so ${name} is on the waitlist.`
    case 'declined':
      return `You said not this time. Your invite link still lets ${name} in.`
    case 'already':
      return answer.state === 'approved'
        ? 'They were let in already.'
        : 'Somebody has said not this time already.'
    case 'refused':
      return answer.message
    case 'gone':
      return 'They took their ask back.'
    case 'not-yours':
      return 'Only its GM can answer that.'
  }
}
