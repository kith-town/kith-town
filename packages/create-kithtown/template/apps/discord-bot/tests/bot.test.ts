/** The bot as Discord calls it: signed requests in, replies out. */
import { describe, expect, test } from 'bun:test'
import { InteractionResponseType, InteractionType } from 'discord-api-types/v10'
import { all } from 'game-reference'
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, viewComponents } from 'kithtown/bot'
import { ruleCard } from '../src/commands'
import worker from '../src/worker/index'

const keys = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair
const env = {
  DISCORD_APPLICATION_ID: '1',
  DISCORD_PUBLIC_KEY: Buffer.from(
    (await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer
  ).toString('hex')
}

async function send(interaction: object): Promise<Response> {
  const body = JSON.stringify(interaction)
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signed = new TextEncoder().encode(timestamp + body)
  const signature = await crypto.subtle.sign('Ed25519', keys.privateKey, signed)
  const headers = {
    [SIGNATURE_HEADER]: Buffer.from(signature).toString('hex'),
    [TIMESTAMP_HEADER]: timestamp
  }
  return worker.fetch(new Request('https://bot.example/', { method: 'POST', body, headers }), env)
}

const command = (name: string, option: string, value: string) =>
  send({
    type: InteractionType.ApplicationCommand,
    data: { name, options: [{ name: option, type: 3, value }] },
    user: { id: '1', username: 'ada' }
  }).then(res => res.text())

describe('the bot', () => {
  test('answers a ping, and refuses a request Discord did not sign', async () => {
    const pong = await send({ type: InteractionType.Ping })
    expect(await pong.json()).toEqual({ type: InteractionResponseType.Pong })
    const forged = new Request('https://bot.example/', { method: 'POST', body: '{"type":1}' })
    expect((await worker.fetch(forged, env)).status).toBe(401)
  })

  test('/rule answers with the text and its page', async () => {
    const [first] = all('rules')
    if (!first) throw new Error('the reference has no rules')
    const reply = await command('rule', 'name', first.name)
    expect(reply).toContain(first.name)
    expect(reply).toContain(`${first.source.book} p.${first.source.page}`)
    expect(await command('rule', 'name', 'no such rule')).toContain('No such rule')
  })

  test('a rule too long for a card is cut, with its link and page kept', () => {
    const source = { book: 'SRD', page: 7 }
    const view = ruleCard({ slug: 'long', name: 'Long', text: 'word '.repeat(2000), source })
    const reply = JSON.stringify(viewComponents(view))
    expect(reply.length).toBeLessThan(4000)
    expect(reply).toContain('/rules/long/')
    expect(reply).toContain('SRD p.7')
  })

  test('/roll rolls, says why it cannot, and credits RANDSUM', async () => {
    const reply = await command('roll', 'dice', '1d1+4')
    expect(reply).toContain('## 5')
    expect(reply).toContain('RANDSUM')
    expect(await command('roll', 'dice', 'nonsense')).toContain('No roll')
  })
})
