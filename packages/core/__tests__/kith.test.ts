import { afterEach, expect, test } from 'bun:test'

const load = (tag: string): Promise<typeof import('../src/kith')> => import(`../src/kith?${tag}`)

afterEach(() => {
  delete process.env.KITH_ORIGIN
})

test('every address is kith.town, and a build that names another Kith.town gets that one', async () => {
  const live = await load('live')
  expect(live.KITH_ACCOUNT_URL).toBe('https://kith.town/account')
  expect(live.kithSignOutHref('lantern')).toStartWith('https://kith.town/auth/sign-out-from/?')
  process.env.KITH_ORIGIN = 'https://staging.kith.town'
  const staging = await load('staging')
  expect(staging.KITH_ACCOUNT.url).toBe('https://staging.kith.town/account')
  expect(staging.kithSignOutHref('lantern')).toStartWith('https://staging.kith.town/')
})
