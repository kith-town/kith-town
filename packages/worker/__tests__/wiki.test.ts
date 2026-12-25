import { describe, expect, test } from 'bun:test'
import { fakeKith } from '@kithtown/client/testing'
import type { WikiAsk, WikiList, WikiPage } from '@kithtown/core/kith'
import { answerKithWiki } from '@kithtown/worker/kith'

const GM = '1'
const PLAYER = '2'
const ODA = {
  title: 'Oda Marrow',
  kind: 'npc',
  summary: 'Keeps the water',
  body: 'Runs the well.',
  pictureUrl: null
}

function world() {
  const kith = fakeKith()
  const send = async (viewer: string, body: BodyInit, type: string, campaignId: string | null) => {
    const request = new Request('https://site.example/wiki', {
      method: 'POST',
      headers: { 'content-type': type },
      body
    })
    const answer = await answerKithWiki(request, {
      kith: kith.binding,
      viewer,
      campaignId,
      runner: 'Mediator'
    })
    return { status: answer.status, ...(await answer.json()) }
  }
  const ask = (viewer: string, one: WikiAsk | object, campaignId: string | null = 'c1') =>
    send(viewer, JSON.stringify(one), 'application/json', campaignId)
  return { kith, ask, send }
}

describe('a campaign’s wiki on a game site', () => {
  test('a player adds a page, and what the GM hides stays from them', async () => {
    const { ask } = world()
    expect(
      await ask(PLAYER, { act: 'add', words: { ...ODA, hidden: true, gmNotes: 'x' } })
    ).toEqual({ status: 200, wiki: { slug: 'oda-marrow' } })
    const secret = { ...ODA, title: 'The Tollkeeper', hidden: true, gmNotes: 'Lies once.' }
    await ask(GM, { act: 'add', words: secret })
    const theirs: WikiList = (await ask(PLAYER, { act: 'list' })).wiki
    expect(theirs.pages.map(page => page.title)).toEqual(['Oda Marrow'])
    expect((await ask(PLAYER, { act: 'page', page: 'the-tollkeeper' })).status).toBe(404)
    const page: WikiPage = (await ask(GM, { act: 'page', page: 'the-tollkeeper' })).wiki
    expect(page).toMatchObject({ hidden: true, gmNotes: 'Lies once.', mayRun: true })
  })

  test('a save names what it was begun from, and an older one is refused', async () => {
    const { ask } = world()
    await ask(PLAYER, { act: 'add', words: ODA })
    const { id, version }: WikiPage = (await ask(PLAYER, { act: 'page', page: 'oda-marrow' })).wiki
    const save = {
      act: 'save',
      page: 'oda-marrow',
      from: { id, version },
      given: ODA.body,
      words: { ...ODA, body: 'Sold the well.' }
    }
    expect((await ask(PLAYER, save)).status).toBe(200)
    expect((await ask(PLAYER, save)).status).toBe(409)
    expect(
      (await ask(PLAYER, { act: 'remove', page: 'oda-marrow', from: { id, version } })).status
    ).toBe(403)
  })

  test('a picture goes as itself, and its address is whole on the site and Kith’s own there', async () => {
    const { kith, ask, send } = world()
    const kept = await send(PLAYER, new Uint8Array([1, 2]), 'image/png', 'c1')
    expect(kept).toEqual({ status: 200, wiki: { url: 'https://kith.town/media/fake.png' } })
    await ask(PLAYER, { act: 'add', words: { ...ODA, pictureUrl: kept.wiki.url } })
    expect(kith.state.wiki[0]?.pictureUrl).toBe('/media/fake.png')
    const { pages }: WikiList = (await ask(PLAYER, { act: 'list' })).wiki
    expect(pages[0]?.pictureUrl).toBe('https://kith.town/media/fake.png')
    expect((await send(PLAYER, 'x', 'image/svg+xml', 'c1')).status).toBe(415)
  })

  test('nothing ill-formed reaches Kith.town', async () => {
    const { kith, ask } = world()
    for (const one of [{}, { act: 'page', page: '..' }, { act: 'add', words: {} }, { act: 'burn' }])
      expect((await ask(GM, one)).status).toBe(400)
    expect(kith.state.asks).toEqual([])
  })

  test('says so when Kith.town is away, or has no such campaign or person', async () => {
    const { kith, ask } = world()
    expect(await ask(GM, { act: 'list' }, null)).toEqual({ status: 200, wiki: null })
    expect((await ask(GM, { act: 'page', page: 'oda' }, null)).status).toBe(404)
    kith.state.up = false
    expect(await ask(GM, { act: 'list' })).toMatchObject({ status: 503 })
    kith.state.up = true
    kith.binding.fetch = async () =>
      Response.json(
        { error: { code: 'unauthenticated', message: 'Sign in first.' } },
        { status: 401 }
      )
    expect((await ask(PLAYER, { act: 'list' })).errorMessage).toContain('Ask your Mediator')
  })
})
