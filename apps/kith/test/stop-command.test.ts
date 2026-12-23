import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it } from 'vitest'
import { FIRST_CIRCLE_ID } from '../src/circles/index.ts'
import { db, schema } from '../src/db/index.ts'
import { SETTING_KEYS, setSetting } from '../src/db/settings.ts'
import { InteractionResponseType, InteractionType, MessageFlags } from '../src/discord/types.ts'
import { createApp } from '../src/http/app.ts'
import { fakeDiscord } from './discord.ts'
import type { PersonId } from '../src/people.ts'
import { testEnv } from './helpers.ts'
import { resetSettings } from './reset-settings.ts'
import { addCampaign, addMember, addPerson } from './rows.ts'

/**
 * `/stop-sign` and `/x-card`: who may press from Discord, which campaign it
 * takes, and that the answer names nobody to anybody else.
 */
const discord = await fakeDiscord()
const app = createApp()

let posted: { channel: string; content: string }[] = []

interface Answer {
  type: number
  data: {
    content?: string
    flags?: number
    components?: { components: { label: string; custom_id: string }[] }[]
    choices?: { name: string; value: string }[]
  }
}

const send = async (request: Promise<Request>): Promise<Answer> => {
  const res = await app.fetch(await request, discord.env(testEnv({ EMAIL: undefined })))
  expect(res.status).toBe(200)
  return res.json()
}

interface From {
  channel?: string
  roles?: string[]
  guild?: string
  campaign?: string
  name?: 'stop-sign' | 'x-card'
  type?: number
}

const type = (user: string, from: From = {}) =>
  send(
    discord.request({
      type: from.type ?? InteractionType.APPLICATION_COMMAND,
      data: {
        name: from.name ?? 'stop-sign',
        ...(from.campaign === undefined
          ? {}
          : { options: [{ name: 'campaign', value: from.campaign, focused: true }] })
      },
      member: { user: { id: user, username: user, global_name: null }, roles: from.roles ?? [] },
      guild_id: from.guild ?? 'g1',
      channel_id: from.channel ?? 'elsewhere'
    })
  )

const signs = () => db(env).select().from(schema.stopSigns).all()
const up = async () => (await signs()).filter(s => s.liftedAt === null).map(s => s.gameId)
const buttons = (answer: Answer) => (answer.data.components ?? []).flatMap(r => r.components)

beforeEach(async () => {
  posted = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    const channel = url.match(/\/channels\/([^/]+)\/messages$/)?.[1]
    if (channel) {
      posted.push({ channel, content: JSON.parse(String(init?.body)).content })
      return Response.json({ id: `msg-${posted.length}`, channel_id: channel })
    }
    if (url.includes('/members/')) return Response.json({ roles: [] })
    return Response.json({ code: 50007, message: 'closed' }, { status: 403 })
  }) as typeof fetch
  for (const table of [
    'campaign_members',
    'publications',
    'stop_signs',
    'jobs',
    'campaigns',
    'users',
    'settings',
    'circle_settings'
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  }
  await resetSettings()
  await setSetting(env, SETTING_KEYS.guildId, 'g1', FIRST_CIRCLE_ID)
  await addCampaign('umbra', {
    name: 'Age of Umbra',
    discordChannelId: 'c-umbra',
    discordRoleId: 'r-umbra'
  })
  await addCampaign('coast', {
    name: 'Eldridge Coast',
    discordChannelId: 'c-coast',
    discordRoleId: 'r-coast'
  })
  for (const person of ['1001', '1002', '1003']) await addPerson(person, person)
  await addMember('umbra', '1001')
  await addMember('umbra', '1003', { role: 'gm' })
})

describe('pressing it from Discord', () => {
  it('puts it up, tells the channel with no name, and answers them alone', async () => {
    const answer = await type('1001', { channel: 'c-umbra' })
    expect(answer.type).toBe(InteractionResponseType.CHANNEL_MESSAGE_WITH_SOURCE)
    expect(answer.data.flags).toBe(MessageFlags.EPHEMERAL)
    expect(answer.data.content).toContain('The stop sign is up for Age of Umbra')
    expect(answer.data.content).toContain('Only the GM is told it was you')
    expect(await up()).toEqual(['umbra'])
    expect(posted.map(p => p.channel)).toEqual(['c-umbra'])
    expect(posted[0]?.content).not.toContain('1001')
  })

  it('tells a GM that the other one learns it was them', async () => {
    const alone = await type('1003', { channel: 'c-umbra' })
    expect(alone.data.content).toContain('doesn’t say who pressed it')
    await env.DB.prepare('DELETE FROM stop_signs').run()
    await addMember('umbra', '1002', { role: 'gm' })
    const answer = await type('1003', { channel: 'c-umbra' })
    expect(answer.data.content).toContain('Only the other GM is told it was you')
  })

  it('answers /x-card by that name', async () => {
    const answer = await type('1001', { name: 'x-card' })
    expect(answer.data.content).toContain('The X Card is up for Age of Umbra')
    expect(await up()).toEqual(['umbra'])
  })

  it('is for anybody with the role, on the roster or not, even with no Kith.town account', async () => {
    const answer = await type('4004', { channel: 'c-umbra', roles: ['r-umbra'] })
    expect(answer.data.content).toContain('is up for Age of Umbra')
    expect(await up()).toEqual(['umbra'])
  })

  it('takes the role from anywhere in the server, but not from another server', async () => {
    await type('4004', { roles: ['r-coast'], guild: 'g2' })
    expect(await up()).toEqual([])
    await type('4004', { roles: ['r-coast'] })
    expect(await up()).toEqual(['coast'])
  })

  it('is not for a stranger, in the channel or by name', async () => {
    const inChannel = await type('1002', { channel: 'c-umbra' })
    expect(inChannel.data.content).toContain('You aren’t in a campaign')
    const named = await type('1002', { campaign: 'umbra' })
    expect(named.data.content).toContain('isn’t a campaign you’re in')
    expect(await signs()).toEqual([])
  })

  it('is not for the players of a campaign hidden from them', async () => {
    await addCampaign('secret', { name: 'Secret', visibility: 'organisers', discordRoleId: 'r-s' })
    await addMember('secret', '1002')
    await type('1002', { campaign: 'secret', roles: ['r-s'] })
    expect(await signs()).toEqual([])
  })

  it('asks which, with nothing up, where they are in several', async () => {
    await addMember('coast', '1001')
    const asked = await type('1001', { name: 'x-card' })
    expect(asked.data.content).toContain('Which game')
    expect(buttons(asked).map(b => b.label)).toEqual(['Age of Umbra', 'Eldridge Coast'])
    expect(await signs()).toEqual([])
    const picked = await send(discord.press(buttons(asked)[1]!.custom_id, { user: { id: '1001' } }))
    expect(picked.data.content).toContain('The X Card is up for Eldridge Coast')
    expect(await up()).toEqual(['coast'])
  })

  it('takes a name typed in full', async () => {
    await type('1001', { campaign: 'age of umbra' })
    expect(await up()).toEqual(['umbra'])
  })

  it('counts a place in one still forming, and a circle’s owner', async () => {
    await addCampaign('new', { name: 'New Game', state: 'FORMING' })
    await db(env)
      .insert(schema.signups)
      .values({
        targetType: 'campaign_forming',
        targetId: 'new',
        userId: '1001' as PersonId,
        position: 1,
        createdAt: 1,
        updatedAt: 1
      })
    const asked = await type('1001')
    expect(buttons(asked).map(b => b.label)).toEqual(['Age of Umbra', 'New Game'])
    expect(await signs()).toEqual([])
  })

  it('sends somebody with the role alone from a DM to the server', async () => {
    const answer = await send(
      discord.request({
        type: InteractionType.APPLICATION_COMMAND,
        data: { name: 'x-card' },
        user: { id: '4004', username: '4004', global_name: null },
        channel_id: 'dm'
      })
    )
    expect(answer.data.content).toContain('use this in that server')
    expect(await signs()).toEqual([])
  })

  it('still says it is up where the campaign’s id is too long for a button', async () => {
    const long = 'a'.repeat(90)
    await addCampaign(long, { name: 'Long', discordChannelId: 'c-long' })
    await addMember(long, '1001')
    const asked = await type('1001')
    expect(buttons(asked).map(b => b.label)).toEqual(['Age of Umbra'])
    expect(asked.data.content).toContain('name it as you type')
    const answer = await type('1001', { channel: 'c-long' })
    expect(answer.data.content).toContain('The stop sign is up for Long')
    expect(await up()).toEqual([long])
  })

  it('alerts nobody twice while theirs is up', async () => {
    await type('1001', { channel: 'c-umbra' })
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 300').run()
    const again = await type('1001', { channel: 'c-umbra' })
    expect(again.data.content).toContain('already up')
    expect(buttons(again).map(b => b.label)).toEqual(['Resume play'])
    expect(await signs()).toHaveLength(1)
    expect(posted).toHaveLength(1)
  })

  it('alerts again where last week’s was never taken down', async () => {
    await type('1001', { channel: 'c-umbra' })
    await env.DB.prepare('UPDATE stop_signs SET created_at = created_at - 604800').run()
    const again = await type('1001', { channel: 'c-umbra' })
    expect(again.data.content).toContain('is up for Age of Umbra')
    expect(await signs()).toHaveLength(2)
    expect(posted).toHaveLength(2)
  })

  it('asks first in the channel of a campaign that is over', async () => {
    await env.DB.prepare(`UPDATE campaigns SET state = 'CONCLUDED' WHERE id = 'coast'`).run()
    const asked = await type('1001', { channel: 'c-coast' })
    expect(buttons(asked).map(b => b.label)).toEqual(['Age of Umbra'])
    expect(await signs()).toEqual([])
  })

  it('says it is up in time, however long its alert takes', async () => {
    const quick = globalThis.fetch
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const url = args[0] instanceof Request ? args[0].url : String(args[0])
      if (url.includes('/channels/c-umbra/')) await new Promise(done => setTimeout(done, 2_600))
      return quick(...args)
    }) as typeof fetch
    const kept: Promise<unknown>[] = []
    const res = await app.fetch(
      await discord.request({
        type: InteractionType.APPLICATION_COMMAND,
        data: { name: 'stop-sign' },
        member: { user: { id: '1001', username: '1001', global_name: null }, roles: [] },
        guild_id: 'g1',
        channel_id: 'c-umbra'
      }),
      discord.env(testEnv({ EMAIL: undefined })),
      {
        waitUntil: (work: Promise<unknown>) => kept.push(work),
        passThroughOnException: () => {},
        props: {}
      } as unknown as ExecutionContext
    )
    const answer = await res.json<Answer>()
    expect(answer.data.content).toContain('is up for Age of Umbra')
    expect(answer.data.content).toContain('still sending the alert')
    expect(buttons(answer).map(b => b.label)).toEqual(['Resume play'])
    await Promise.all(kept)
    expect(posted).toHaveLength(1)
  })

  it('asks first in another campaign’s channel', async () => {
    const asked = await type('1001', { channel: 'c-coast' })
    expect(buttons(asked).map(b => b.label)).toEqual(['Age of Umbra'])
    expect(await signs()).toEqual([])
  })

  it('offers those they may press as they type, the role’s included', async () => {
    const offered = await type('1001', {
      type: InteractionType.APPLICATION_COMMAND_AUTOCOMPLETE,
      campaign: '',
      roles: ['r-coast']
    })
    expect(offered.data.choices?.map(c => c.value)).toEqual(['umbra', 'coast'])
  })
})

describe('taking it down from Discord', () => {
  const liftOf = (answer: Answer) => buttons(answer)[0]!.custom_id

  it('is whoever pressed it’s, and says so in place of the answer', async () => {
    const answer = await type('1001', { channel: 'c-umbra' })
    const down = await send(discord.press(liftOf(answer), { user: { id: '1001' } }))
    expect(down.type).toBe(InteractionResponseType.UPDATE_MESSAGE)
    expect(down.data).toMatchObject({ components: [] })
    expect(await up()).toEqual([])
  })

  it('names the campaign to nobody outside it', async () => {
    const lift = liftOf(await type('1001', { channel: 'c-umbra' }))
    const answer = await send(discord.press(lift, { user: { id: '9999' } }))
    expect(answer.data.content).not.toContain('Umbra')
    expect(await up()).toEqual(['umbra'])
  })

  it('takes down the pause it was for, never a newer one', async () => {
    const lift = liftOf(await type('1003', { channel: 'c-umbra' }))
    await env.DB.prepare('UPDATE stop_signs SET lifted_at = created_at').run()
    await type('1001', { channel: 'c-umbra' })
    // A minute later, as far as the row says.
    await env.DB.prepare(
      'UPDATE stop_signs SET created_at = created_at + 60 WHERE lifted_at IS NULL'
    ).run()
    const old = await send(discord.press(lift, { user: { id: '1003' } }))
    expect(old.data.content).toContain('still up')
    expect(await up()).toEqual(['umbra'])
  })

  it('is no longer theirs once somebody else has pressed it, but is the GM’s', async () => {
    const lift = liftOf(await type('1001', { channel: 'c-umbra' }))
    const second = await type('4004', { channel: 'c-umbra', roles: ['r-umbra'] })
    expect(buttons(second)).toEqual([])
    await send(discord.press(lift, { user: { id: '1001' } }))
    await send(discord.press(lift, { user: { id: '1002' } }))
    expect(await up()).toHaveLength(2)
    // Shown before the second press, the button asks the GM again first.
    const asked = await send(discord.press(lift, { user: { id: '1003' } }))
    expect(asked.data.content).toContain('pressed again since')
    expect(await up()).toHaveLength(2)
    await send(discord.press(liftOf(asked), { user: { id: '1003' } }))
    expect(await up()).toEqual([])
  })
})
