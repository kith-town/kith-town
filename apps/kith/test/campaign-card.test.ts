import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { db, schema } from '../src/db/index.ts'
import { createApp } from '../src/http/app.ts'
import { InteractionResponseType, InteractionType, MessageFlags } from '../src/discord/types.ts'
import { fakeDiscord } from './discord.ts'
import { campaignCard, renderCampaignCard } from '../src/commands/campaign-card.ts'
import { addCampaign, addMember, addPerson, addSession } from './rows.ts'

/**
 * `/campaign`: a campaign's card, posted for the channel. The questions are
 * which campaign it picks, that only somebody on the roster can post it, and
 * that a recap only comes along in the campaign's own channel.
 */
const discord = await fakeDiscord()
const app = createApp()
const ASOF = new Date('2026-09-14T12:00:00Z')
const NOW = Math.floor(ASOF.getTime() / 1000)
const DAY = 86_400

const campaign = (
  id: string,
  name: string,
  channel: string | null = null,
  visibility: 'public' | 'members' | 'organisers' = 'public'
) => addCampaign(id, { name, discordChannelId: channel, tagline: 'Rust *and* ruin', visibility })

async function member(campaignId: string, userId: string) {
  await addPerson(userId, userId)
  await addMember(campaignId, userId, { joinedAt: NOW - DAY })
}

const session = (
  campaignId: string,
  number: number,
  startsAt: number,
  state: 'SCHEDULED' | 'CONFIRMED' | 'LOCKED' | 'CANCELLED' | 'PLAYED' = 'SCHEDULED'
) => addSession(`${campaignId}-s${number}`, campaignId, startsAt, { number, state })

function command(userId: string, channel: string, options?: { name: string; value: string }[]) {
  return discord.request({
    type: InteractionType.APPLICATION_COMMAND,
    data: { name: 'campaign', ...(options ? { options } : {}) },
    member: { user: { id: userId, username: userId, global_name: null }, roles: [] },
    guild_id: 'g',
    channel_id: channel
  })
}

beforeEach(async () => {
  for (const table of [
    'session_logs',
    'campaign_members',
    'jobs',
    'sessions',
    'campaigns',
    'users'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
})

describe('which campaign', () => {
  it("takes the caller's only campaign", async () => {
    await campaign('umbra', 'Age of Umbra')
    await member('umbra', 'ada')
    const answer = await campaignCard(env, 'ada', undefined, ['elsewhere'], ASOF)
    expect(answer.kind === 'card' && answer.card.id).toBe('umbra')
  })

  it("takes this channel's campaign over the caller's others", async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await campaign('coast', 'Eldridge Coast', 'c-coast')
    await member('umbra', 'ada')
    await member('coast', 'ada')
    const answer = await campaignCard(env, 'ada', undefined, ['c-coast'], ASOF)
    expect(answer.kind === 'card' && answer.card.id).toBe('coast')
    expect((await campaignCard(env, 'ada', undefined, ['c-other'], ASOF)).kind).toBe('pick')
  })

  it("refuses a campaign the caller isn't on, and a caller on none", async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    expect((await campaignCard(env, 'bea', 'umbra', ['c-umbra'], ASOF)).kind).toBe('not-yours')
    expect((await campaignCard(env, 'bea', undefined, ['c-umbra'], ASOF)).kind).toBe('none')
    expect((await campaignCard(env, 'ada', 'nowhere', ['c-umbra'], ASOF)).kind).toBe('not-yours')
  })

  it("posts a campaign that isn't public only in its own channel, threads included", async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra', 'members')
    await member('umbra', 'ada')
    expect((await campaignCard(env, 'ada', 'umbra', ['c-other'], ASOF)).kind).toBe('elsewhere')
    const inThread = await campaignCard(env, 'ada', undefined, ['thread-1', 'c-umbra'], ASOF)
    expect(inThread.kind).toBe('card')
  })

  it('posts a campaign kept to its GM only for the GM', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra', 'organisers')
    await member('umbra', 'ada')
    expect((await campaignCard(env, 'ada', 'umbra', ['c-umbra'], ASOF)).kind).toBe('not-yours')
  })

  it('keeps a public test campaign out of other channels', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await db(env).update(schema.campaigns).set({ staging: 1 })
    await member('umbra', 'ada')
    expect((await campaignCard(env, 'ada', 'umbra', ['c-other'], ASOF)).kind).toBe('elsewhere')
    expect((await campaignCard(env, 'ada', 'umbra', ['c-umbra'], ASOF)).kind).toBe('not-yours')
  })

  it('refuses a ghost, who no longer plays', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    await db(env).update(schema.campaignMembers).set({ ghost: 1 })
    expect((await campaignCard(env, 'ada', 'umbra', ['c-umbra'], ASOF)).kind).toBe('not-yours')
    expect((await campaignCard(env, 'ada', undefined, ['c-umbra'], ASOF)).kind).toBe('none')
  })
})

describe('the card', () => {
  it('lists the next sessions, skips called-off ones, and brings the recap only home', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    const played = await session('umbra', 1, NOW - 7 * DAY, 'PLAYED')
    await session('umbra', 2, NOW + DAY, 'CANCELLED')
    await session('umbra', 3, NOW + 2 * DAY, 'CONFIRMED')
    await session('umbra', 4, NOW + 9 * DAY)
    await db(env).insert(schema.sessionLogs).values({
      sessionId: played,
      author: 'ada',
      body: 'We found the wreck.\n\n@everyone it was huge'
    })

    const home = await campaignCard(env, 'ada', undefined, ['c-umbra'], ASOF)
    if (home.kind !== 'card') throw new Error(home.kind)
    expect(home.card.sessions.map(s => s.startsAt)).toEqual([NOW + 2 * DAY, NOW + 9 * DAY])
    const text = renderCampaignCard(home.card, ASOF)
    expect(text).toContain('## Age of Umbra')
    expect(text).toContain('*Rust \\*and\\* ruin*')
    expect(text).toContain(`**Next session** <t:${NOW + 2 * DAY}:F>`)
    expect(text).toContain('· confirmed')
    expect(text).toContain('**Channel** <#c-umbra>')
    expect(text).toContain('> We found the wreck.')

    const away = await campaignCard(env, 'ada', 'umbra', ['c-other'], ASOF)
    if (away.kind !== 'card') throw new Error(away.kind)
    expect(away.card.recap).toBeNull()
    expect(renderCampaignCard(away.card, ASOF)).not.toContain('Last recap')
  })

  it('keeps a locked session, which is still played', async () => {
    await campaign('umbra', 'Age of Umbra')
    await member('umbra', 'ada')
    await session('umbra', 1, NOW + DAY, 'LOCKED')
    const answer = await campaignCard(env, 'ada', undefined, [], ASOF)
    if (answer.kind !== 'card') throw new Error(answer.kind)
    expect(answer.card.sessions.map(s => s.startsAt)).toEqual([NOW + DAY])
  })

  it("lets nothing in a recap reach the card's own markdown", async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    const played = await session('umbra', 1, NOW - DAY, 'PLAYED')
    await db(env)
      .insert(schema.sessionLogs)
      .values({ sessionId: played, author: 'ada', body: '```\n# Big\n[x](https://evil.example)' })
    const answer = await campaignCard(env, 'ada', undefined, ['c-umbra'], ASOF)
    if (answer.kind !== 'card') throw new Error(answer.kind)
    const text = renderCampaignCard(answer.card, ASOF)
    expect(text).toContain('> \\`\\`\\`')
    expect(text).toContain('> \\# Big')
    expect(text).toContain('> \\[x\\]\\(https://evil.example\\)')
  })

  it('leaves a number alone and escapes only the list mark after it', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    const played = await session('umbra', 1, NOW - DAY, 'PLAYED')
    await db(env)
      .insert(schema.sessionLogs)
      .values({ sessionId: played, author: 'ada', body: '1. We reached it\n3 goblins' })
    const answer = await campaignCard(env, 'ada', undefined, ['c-umbra'], ASOF)
    if (answer.kind !== 'card') throw new Error(answer.kind)
    const text = renderCampaignCard(answer.card, ASOF)
    expect(text).toContain('> 1\\. We reached it')
    expect(text).toContain('> 3 goblins')
  })

  it('escapes mentions and timestamps in a recap', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')
    const played = await session('umbra', 1, NOW - DAY, 'PLAYED')
    await db(env)
      .insert(schema.sessionLogs)
      .values({ sessionId: played, author: 'ada', body: 'Thanks <@123> at <t:1:F>' })
    const answer = await campaignCard(env, 'ada', undefined, ['c-umbra'], ASOF)
    if (answer.kind !== 'card') throw new Error(answer.kind)
    expect(renderCampaignCard(answer.card, ASOF)).toContain('Thanks \\<@123> at \\<t:1:F>')
  })

  it('escapes masked links in the name and tagline', () => {
    const text = renderCampaignCard(
      {
        id: 'x',
        name: '[Join](https://phish.example)',
        system: null,
        tagline: '[Claim](https://phish.example)',
        channelId: null,
        sessions: [],
        recap: null
      },
      ASOF
    )
    expect(text).not.toMatch(/(?<!\\)\[/)
  })

  it('stays under Discord’s 2000 characters, dropping the recap first', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    const text = renderCampaignCard(
      {
        id: 'umbra',
        name: 'n'.repeat(500),
        system: 's'.repeat(500),
        tagline: '*'.repeat(2000),
        channelId: 'c-umbra',
        sessions: [],
        recap: { body: '_'.repeat(400), startsAt: NOW }
      },
      ASOF
    )
    expect(text.length).toBeLessThanOrEqual(2000)
  })

  it('says plainly when nothing is on the calendar', async () => {
    await campaign('umbra', 'Age of Umbra')
    await member('umbra', 'ada')
    const answer = await campaignCard(env, 'ada', undefined, [], ASOF)
    if (answer.kind !== 'card') throw new Error(answer.kind)
    expect(renderCampaignCard(answer.card, ASOF)).toContain('nothing on the calendar yet')
  })
})

describe('the command', () => {
  it('posts the card for the channel, pinging nobody, with a link to Kith', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    await member('umbra', 'ada')

    const res = await app.fetch(await command('ada', 'c-umbra'), discord.env(env))
    const json = (await res.json()) as {
      type: number
      data: {
        content: string
        flags?: number
        allowed_mentions: { parse: string[] }
        components: { components: { url: string }[] }[]
      }
    }
    expect(json.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(json.data.flags).toBe(MessageFlags.SUPPRESS_EMBEDS)
    expect(json.data.allowed_mentions).toEqual({ parse: [] })
    expect(json.data.content).toContain('Age of Umbra')
    expect(json.data.components[0]?.components[0]?.url).toMatch(/\/games\/umbra$/)
  })

  it('refuses privately', async () => {
    await campaign('umbra', 'Age of Umbra', 'c-umbra')
    const res = await app.fetch(
      await command('bea', 'c-umbra', [{ name: 'campaign', value: 'umbra' }]),
      discord.env(env)
    )
    const json = (await res.json()) as { data: { content: string; flags: number } }
    expect(json.data.flags).toBe(MessageFlags.EPHEMERAL)
    expect(json.data.content).toContain("isn't a campaign you're on")
  })

  it('autocompletes only the caller’s own campaigns', async () => {
    await campaign('umbra', 'Age of Umbra')
    await campaign('coast', 'Eldridge Coast')
    await member('umbra', 'ada')
    const res = await app.fetch(
      await discord.request({
        type: InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
        data: { name: 'campaign', options: [{ name: 'campaign', value: 'age', focused: true }] },
        member: { user: { id: 'ada', username: 'ada', global_name: null }, roles: [] },
        guild_id: 'g'
      }),
      discord.env(env)
    )
    const json = (await res.json()) as { data: { choices: { value: string }[] } }
    expect(json.data.choices.map(c => c.value)).toEqual(['umbra'])
  })
})
