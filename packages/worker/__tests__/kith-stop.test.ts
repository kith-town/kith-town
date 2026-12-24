import { describe, expect, test } from 'bun:test'
import {
  forgetStopPresser,
  hearKithStop,
  liftStop,
  NO_STOP,
  pressStop,
  stopSeen,
  stopTaken,
  stoppedOf,
  tellStop
} from '../src/kith/index'
import type { StopState } from '../src/kith/index'

const GM = { account: 'gm', runs: true }
const ada = { account: 'ada', runs: false }
const bo = { account: 'bo', runs: false }
const press = (state: StopState, who: string, id = `press-${who}`, now = 100): StopState =>
  pressStop(state, { id, account: who, name: who, gm: 'gm' }, now).state
const upOnKith = (...who: string[]) =>
  who.map(w => ({ id: `press-${w}`, account: w, name: w, gm: 'gm' }))

describe('the Stop Sign in a site’s room', () => {
  test('nobody but the GM is told who, and the GM never of themselves', () => {
    const state = press(NO_STOP, 'ada')
    expect(stopSeen(state, bo)).toEqual({ at: 100, mine: false, mayLift: false })
    expect(stopSeen(state, ada)).toEqual({ at: 100, mine: true, mayLift: true })
    expect(stopSeen(state, GM)).toEqual({ at: 100, mine: false, mayLift: true, by: 'ada' })
    expect(stopSeen(press(NO_STOP, 'gm'), GM)?.by).toBeUndefined()
  })

  test('somebody made GM since is not told of an earlier press', () => {
    const seen = stopSeen(press(NO_STOP, 'ada'), { account: 'bo', runs: true })
    expect(seen).toEqual({ at: 100, mine: false, mayLift: true })
  })

  test('pressed by two, only the GM takes it down', () => {
    const state = press(press(NO_STOP, 'ada'), 'bo')
    expect(liftStop(state, ada, 100)).toBeNull()
    expect(liftStop(state, GM, 100)?.ids).toEqual(['press-ada', 'press-bo'])
  })

  test('taking down an older pause leaves the one that is up', () => {
    const down = liftStop(press(NO_STOP, 'ada'), ada, 100)?.state ?? NO_STOP
    const again = press(down, 'ada', 'press-2', 100)
    expect(again.at).toBe(101)
    expect(liftStop(again, ada, 100)?.state).toBe(again)
  })

  test('pressed twice by one person, it is one press', () => {
    const once = press(NO_STOP, 'ada')
    expect(pressStop(once, { id: 'x', account: 'ada', name: 'ada', gm: 'gm' }, 200)).toEqual({
      state: once,
      id: 'press-ada'
    })
  })

  test('goes up and comes down with Kith.town', () => {
    const up = hearKithStop(NO_STOP, { rev: 1, up: upOnKith('ada') }, 100).state
    expect(stopSeen(up, GM)?.by).toBe('ada')
    const down = hearKithStop(up, { rev: 2, up: [] }, 200).state
    expect(stopSeen(down, GM)).toBeNull()
    // What was said before that, arriving late, changes nothing.
    expect(hearKithStop(down, { rev: 1, up: upOnKith('ada') }, 300).state.at).toBeNull()
  })

  test('a press Kith.town has not taken yet stays up when it says there is none', () => {
    const state = press(NO_STOP, 'ada')
    expect(hearKithStop(state, { rev: 1, up: [] }, 100).state.at).toBe(100)
    const taken = stopTaken(state, 'press-ada', 'press-ada')
    expect(hearKithStop(taken, { rev: 1, up: [] }, 100).state.at).toBeNull()
  })

  test('one taken down here never comes back, and Kith.town is told', () => {
    const down = liftStop(press(NO_STOP, 'ada'), GM, 100)?.state ?? NO_STOP
    const heard = hearKithStop(down, { rev: 9, up: upOnKith('ada') }, 200)
    expect(heard.lifted).toEqual(['press-ada'])
    expect(heard.state.at).toBeNull()
  })

  test('Kith.town’s own id for a press stands for it, and is not a second one', () => {
    const state = press(NO_STOP, 'ada', 'mine')
    expect(stopTaken(state, 'mine', 'theirs').presses.map(p => p.id)).toEqual(['theirs'])
    const both = hearKithStop(state, { rev: 1, up: upOnKith('ada') }, 100).state
    expect(stopTaken(both, 'mine', 'press-ada').presses).toHaveLength(1)
  })

  test('a presser who left leaves the pause and no name', () => {
    const state = forgetStopPresser(press(NO_STOP, 'ada'), 'ada')
    expect(stopSeen(state, GM)).toEqual({ at: 100, mine: false, mayLift: true })
    expect(JSON.stringify(state.presses)).not.toContain('"ada"')
  })
})

describe('what Kith.town sends', () => {
  test('is checked', () => {
    const person = { discordId: '123', aliases: [] }
    const up = [{ id: 'press-ada', person, name: 'Ada', gm: person }]
    expect(stoppedOf({ kithCampaignId: 'umbra', rev: 1, up })).toEqual({
      kithCampaignId: 'umbra',
      rev: 1,
      up: [{ id: 'press-ada', names: ['123'], name: 'Ada', gm: ['123'] }]
    })
    expect(stoppedOf({ kithCampaignId: 'a b', rev: 1, up })).toBeNull()
    expect(stoppedOf({ kithCampaignId: 'umbra', rev: 1, up: [{ id: '../x' }] })).toBeNull()
    expect(stoppedOf(null)).toBeNull()
  })
})

test('a second GM here is not shown a name meant for Kith.town’s', () => {
  const pressed = pressStop(NO_STOP, { id: 'press-1', account: 'ada', name: 'Ada', gm: 'bo' }, 1)
  const { state } = hearKithStop(
    pressed.state,
    { rev: 1, up: [{ id: 'press-1', account: 'ada', name: 'Ada', gm: 'rowan' }] },
    2
  )
  expect(stopSeen(state, { account: 'bo', runs: true })).not.toHaveProperty('by')
  expect(stopSeen(state, { account: 'rowan', runs: true })?.by).toBe('Ada')
})

describe('telling the table', () => {
  const answer = {
    id: 'k1',
    channel: true,
    posted: true,
    unconfirmed: false,
    emailed: false,
    postGaveUp: false,
    emailGaveUp: false,
    toldGm: true,
    gmReached: true
  }
  const told = async (press: Parameters<typeof tellStop>[0]['press']) => {
    let posts = 0
    const alert = await tellStop({
      press,
      post: async () => {
        posts++
        return 'sent'
      }
    })
    return { ...alert, posts }
  }

  test('Kith.town posts it, or keeps trying, and the site’s bot stays quiet', async () => {
    expect(await told(async () => answer)).toMatchObject({ kithId: 'k1', posted: true, posts: 0 })
    const trying = await told(async () => ({ ...answer, posted: false }))
    expect(trying).toMatchObject({ trying: true, posts: 0 })
  })

  test('the site’s bot posts where Kith.town has no channel, is away or isn’t linked', async () => {
    expect(
      (await told(async () => ({ ...answer, channel: false, posted: false, postGaveUp: true })))
        .posts
    ).toBe(1)
    expect((await told(null)).posts).toBe(1)
    const away = await told(async () => {
      throw new Error('away')
    })
    expect(away).toMatchObject({ kithId: null, posted: true, posts: 1 })
  })
})

describe('one person’s presses', () => {
  test('are theirs to take down, however many Kith.town counts', () => {
    const up = ['press-1', 'press-2'].map(id => ({ id, account: 'ada', name: 'ada', gm: null }))
    const { state } = hearKithStop(NO_STOP, { rev: 1, up }, 100)
    const seen = stopSeen(state, { account: 'ada', runs: false })
    expect(seen?.mayLift).toBe(true)
    expect(liftStop(state, { account: 'ada', runs: false }, seen?.at ?? 0)?.ids).toEqual([
      'press-1',
      'press-2'
    ])
  })

  test('stands for a new one, where Kith.town still had it up', () => {
    const ada = { account: 'ada', name: 'ada', gm: null }
    const first = pressStop(NO_STOP, { id: 'press-1', ...ada }, 100).state
    const lifted = liftStop(first, { account: 'ada', runs: false }, 100)?.state ?? first
    const again = stopTaken(
      pressStop(lifted, { id: 'press-2', ...ada }, 200).state,
      'press-2',
      'press-1'
    )
    const heard = hearKithStop(
      again,
      { rev: 1, up: [{ id: 'press-1', account: 'ada', name: 'ada', gm: null }] },
      300
    )
    expect(heard.lifted).toEqual([])
    expect(heard.state.at).not.toBeNull()
  })

  test('posted by Kith.town elsewhere, the site’s bot stays quiet', async () => {
    let posts = 0
    const alert = await tellStop({
      press: async () => ({
        id: 'k1',
        channel: false,
        posted: true,
        unconfirmed: false,
        emailed: true,
        toldGm: true,
        gmReached: true,
        postGaveUp: false,
        emailGaveUp: false
      }),
      post: async () => {
        posts++
        return 'sent'
      }
    })
    expect([alert.posted, posts]).toEqual([true, 0])
  })
})
