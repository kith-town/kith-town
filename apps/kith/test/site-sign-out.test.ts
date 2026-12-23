import { env } from 'cloudflare:test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Env } from '../src/env.ts'
import {
  armSignOuts,
  forgetSignOutNames,
  signOutAgain,
  signOutAsks,
  signOutOfSites,
  tellSignOuts
} from '../src/site-sign-out.ts'

/** A new password on Kith signs the person out of the game sites. */

const asked = vi.fn(async (_input: unknown) => ({ ok: true }))
const AT = Date.now()

const bindings = (duality: unknown = { signedOut: asked }) =>
  ({ ...env, SALVAGEUNION: { signedOut: asked }, DUALITY_TOWN: duality }) as unknown as Env

const jobs = async () =>
  (await env.DB.prepare('SELECT payload FROM jobs').all<{ payload: string }>()).results.map(
    ({ payload }) => JSON.parse(payload) as Record<string, unknown>
  )

beforeEach(async () => {
  asked.mockClear()
  for (const table of ['jobs', 'sign_in_accounts'])
    await env.DB.prepare(`DELETE FROM ${table}`).run()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

describe('a new password on Kith', () => {
  it('is told to every site at once, by the account it is for', async () => {
    await signOutOfSites(bindings(), 'a-1', AT)
    expect(asked.mock.calls).toEqual(Array(2).fill([{ accountId: 'a-1', at: AT }]))
    // And once more in a minute, for a sign-in that was halfway through.
    expect((await jobs()).map(({ told }) => told)).toEqual([1, 1])
  })

  it('names the Discord that was just taken off, now and when asked again', async () => {
    const names = { accountId: 'a-1', attachedDiscord: '1001' }
    const asks = signOutAsks('a-1', AT, names)
    await env.DB.batch(armSignOuts(bindings(), asks))
    await tellSignOuts(bindings(), asks)
    for (const job of await jobs()) await signOutAgain(bindings(), job)
    expect(asked.mock.calls).toEqual(Array(4).fill([{ ...names, at: AT }]))
    // Nothing is left saying whose that Discord was.
    expect(await jobs()).toEqual([])
  })

  it('forgets that Discord with the data of either', async () => {
    for (const [account, discord] of [
      ['a-1', '1001'],
      ['a-2', '1002'],
      ['a-3', '1003']
    ] as const)
      await env.DB.batch(
        armSignOuts(
          bindings(),
          signOutAsks(account, AT, { accountId: account, attachedDiscord: discord })
        )
      )
    await forgetSignOutNames(bindings(), ['a-1'], null)
    await forgetSignOutNames(bindings(), [], '1002')
    const named = (await jobs()).filter(({ names }) => names).map(({ accountId }) => accountId)
    expect(named).toEqual(['a-3', 'a-3'])
    expect(await jobs()).toHaveLength(6)
  })

  it('is told again to a site that was away, until it answers', async () => {
    // One that doesn't take it yet refuses the call the same way.
    await signOutOfSites(bindings({}), 'a-1', AT)
    const job = (await jobs()).find(({ site }) => site === 'duality-town')
    expect(job).toEqual({ site: 'duality-town', accountId: 'a-1', at: AT })
    await expect(signOutAgain(bindings({}), job!)).rejects.toThrow('hasn’t signed them out')
    // One that had, and is away by the time all it knows is the account: left at that.
    await signOutAgain(bindings({}), { ...job, told: 1, at: AT - 3_600_000 })
    asked.mockClear()
    await signOutAgain(bindings(), job!)
    expect(asked).toHaveBeenCalledTimes(1)
  })
})
