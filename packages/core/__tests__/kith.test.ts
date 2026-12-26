import { afterEach, expect, test } from 'bun:test'

const load = (tag: string): Promise<typeof import('../src/kith')> => import(`../src/kith?${tag}`)

afterEach(() => {
  delete process.env.KITH_ORIGIN
})

test('every address is kith.town, and a build that names another Kith.town gets that one', async () => {
  const live = await load('live')
  expect(live.KITH_ACCOUNT_URL).toBe('https://kith.town/account')
  process.env.KITH_ORIGIN = 'https://staging.kith.town'
  const staging = await load('staging')
  expect(staging.KITH_ACCOUNT.url).toBe('https://staging.kith.town/account')
})

test('the wiki’s buttons write their symbols, and take them back', async () => {
  const { wikiMark } = await load('marks')
  const at = (text: string, from: number, to = from) => ({ text, from, to })
  expect(wikiMark('bold', at('a lamp', 2, 6))).toEqual(at('a **lamp**', 4, 8))
  expect(wikiMark('bold', at('a **lamp**', 4, 8))).toEqual(at('a lamp', 2, 6))
  expect(wikiMark('italic', at('**lamp**', 2, 6))).toEqual(at('***lamp***', 3, 7))
  expect(wikiMark('italic', at('***lamp***', 3, 7))).toEqual(at('**lamp**', 2, 6))
  expect(wikiMark('heading', at('one\ntwo', 5))).toEqual(at('one\n# two', 9))
  expect(wikiMark('list', at('one\ntwo', 1, 5))).toEqual(at('- one\n- two', 11))
  expect(wikiMark('list', at('- one\n- two', 1, 9))).toEqual(at('one\ntwo', 7))
  expect(wikiMark('list', at('', 0))).toEqual(at('- ', 2))
  expect(wikiMark('link', at('to Hob', 3, 6))).toEqual(at('to [[Hob]]', 8))
  expect(wikiMark('list', at('one\ntwo', 0, 4))).toEqual(at('- one\ntwo', 5))
  expect(wikiMark('heading', at('\nfoo', 0))).toEqual(at('# \nfoo', 2))
  expect(wikiMark('link', at('to Hob now', 3, 7))).toEqual(at('to [[Hob]] now', 8))
  expect(wikiMark('bold', at('to Hob now', 3, 7))).toEqual(at('to **Hob** now', 5, 8))
  expect(wikiMark('link', at('a [b]', 0, 5))).toEqual(at('a [b][[]]', 7))
})
