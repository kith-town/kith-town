import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isClosedDm, isUnknownMember } from '../src/discord/rest.ts'
import { giveRoleTo, memberOf, openDmTo } from '../src/discord/to-person.ts'
import { mention, plainName, unnamed } from '../src/people.ts'
import { discord } from './rows.ts'

/**
 * Somebody signed in without Discord (`account:<id>`) is never named to
 * Discord: each call about a person (`discord/to-person.ts`) answers for them, in Discord's own
 * shape for somebody it can't reach, without a request going out. And no code
 * outside those calls may name a user to Discord, so a new call can't skip it.
 */
const standIn = 'account:3f2a9c1e-0000-4000-8000-000000000000'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Discord calls for somebody without Discord', () => {
  it('answers without asking Discord', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch')
    await expect(openDmTo(env, standIn)).rejects.toSatisfy(isClosedDm)
    await expect(memberOf(env, '1', standIn)).rejects.toSatisfy(isUnknownMember)
    await expect(giveRoleTo(env, '1', standIn, '2')).rejects.toSatisfy(isUnknownMember)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('names them in words, never as a mention', () => {
    expect(mention(null, 'Bea')).toBe('**Bea**')
    expect(mention(discord('123456789012345678'), 'Cal')).toBe('<@123456789012345678>')
    expect(unnamed(null)).toBe('Someone')
    // One line, no markdown or link of their own.
    expect(plainName('Bea\n**Called off**\n-# [x](https://e.example)')).toBe(
      'Bea \\*\\*Called off\\*\\* \\-\\# \\[x\\](https\\://e.example)'
    )
    expect(plainName('  ')).toBe('Someone')
  })
})

const sources = import.meta.glob('../src/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>

describe('the guard', () => {
  it('reads the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50)
  })

  it('is the only way a user id reaches Discord', () => {
    // A path naming a user or a member, or a DM's recipient: only `discord/rest.ts`,
    // whose calls take a `DiscordId` alone, which nobody without Discord has. `discord/staging.ts`
    // is only its answer on staging, and calls no path of Discord's but the webhook's.
    const naming = /\/users\/\$\{|\/members\/\$\{|recipient_id/
    const outside = Object.entries(sources)
      .filter(([path, text]) => !/\/discord\/(rest|staging)\.ts$/.test(path) && naming.test(text))
      .map(([path]) => path)
    expect(outside).toEqual([])
  })

  it('is the only place a mention is written', () => {
    // `people.ts` writes `<@id>` for a Discord id and a name for anybody without one.
    const writing = /<@\$\{/
    const outside = Object.entries(sources)
      .filter(([path, text]) => !path.endsWith('/people.ts') && writing.test(text))
      .map(([path]) => path)
    expect(outside).toEqual([])
  })
})
