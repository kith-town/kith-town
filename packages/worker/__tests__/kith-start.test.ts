import { describe, expect, it } from 'bun:test'
import { KithError, type KithBinding } from '@kithtown/client'
import {
  KithStartRefusal,
  kithCampaignName,
  kithPicks,
  kithSaidNo,
  pickOnKith
} from '@kithtown/worker/kith'

const VIEWER = '123456789012345678'

/** A Kith that gives `answers` in turn, the last one ever after; an Error is a Kith that is away. */
function kith(...answers: readonly ([number, unknown] | Error)[]) {
  const bodies: unknown[] = []
  const binding: KithBinding = {
    async fetch(request) {
      const answer = answers[Math.min(bodies.length, answers.length - 1)]
      const text = await request.text()
      bodies.push(text ? JSON.parse(text) : null)
      if (answer === undefined || answer instanceof Error) throw answer ?? new Error('no answer')
      return Response.json(answer[1], { status: answer[0] })
    }
  }
  return { binding, bodies }
}

const no = (status: number, code: string): [number, unknown] => [
  status,
  { error: { code, message: 'No.' } }
]
const codeOf = (work: Promise<unknown>) =>
  work.then(
    () => 'made',
    (error: unknown) => (error instanceof KithStartRefusal ? error.code : error)
  )

describe('kithSaidNo', () => {
  it('is a no only when Kith heard and answered one', () => {
    expect(kithSaidNo(new KithError(409, 'conflict', 'Taken'))).toBe(true)
    expect(kithSaidNo(new KithError(404, 'not_found', 'None'))).toBe(true)
    for (const status of [408, 429, 500, 503])
      expect(kithSaidNo(new KithError(status, 'rate_limited', 'Later'))).toBe(false)
    expect(kithSaidNo(new Error('away'))).toBe(false)
  })
})

describe('kithPicks', () => {
  const salt = { campaignId: 'c1', name: 'The Salt Road' }
  const tide = { campaignId: 'c2', name: 'Low Tide' }

  it('adds what the site holds that Kith left out', async () => {
    const { binding } = kith([200, { campaigns: [salt] }])
    expect(
      await kithPicks(binding, VIEWER, async () => [{ ...salt, name: 'Older' }, tide])
    ).toEqual([salt, tide])
  })

  it('reads what the site holds after Kith has answered', async () => {
    const { binding, bodies } = kith([200, { campaigns: [] }])
    const held = async () => (bodies.length === 1 ? [tide] : [])
    expect(await kithPicks(binding, VIEWER, held)).toEqual([tide])
  })

  it('says whether they have no account there or Kith is away', async () => {
    expect(await codeOf(kithPicks(kith(no(403, 'forbidden')).binding, VIEWER))).toBe('unknown')
    expect(await codeOf(kithPicks(kith(no(500, 'internal')).binding, VIEWER))).toBe('away')
    expect(
      await codeOf(kithPicks(kith(new Error('down')).binding, VIEWER, async () => [tide]))
    ).toBe('away')
  })
})

describe('pickOnKith', () => {
  const pick = { siteCampaignId: 'g1', name: '  The Salt Road ', campaignId: 'c1' }

  it('notes the pick, its name as Kith takes one', async () => {
    const { binding, bodies } = kith([200, { campaignId: 'c1' }])
    expect(await pickOnKith(binding, VIEWER, pick)).toEqual({ campaignId: 'c1' })
    expect(bodies).toEqual([{ ...pick, name: 'The Salt Road' }])
  })

  it('asks once more after a stumble', async () => {
    const { binding, bodies } = kith(new Error('down'), [200, { campaignId: 'c1' }])
    expect(await codeOf(pickOnKith(binding, VIEWER, pick))).toBe('made')
    expect(bodies).toHaveLength(2)
  })

  it('takes a no at its word, and is unsure of anything else', async () => {
    const taken = kith(no(409, 'conflict'))
    expect(await codeOf(pickOnKith(taken.binding, VIEWER, pick))).toBe('notFree')
    expect(taken.bodies).toHaveLength(1)
    const busy = kith(no(429, 'rate_limited'))
    expect(await codeOf(pickOnKith(busy.binding, VIEWER, pick))).toBe('unsure')
    expect(busy.bodies).toHaveLength(2)
    // The stumble may have hidden a no.
    expect(
      await codeOf(pickOnKith(kith(new Error('down'), no(409, 'conflict')).binding, VIEWER, pick))
    ).toBe('notFree')
  })
})

describe('kithCampaignName', () => {
  it('cuts a long name without cutting a character in two', () => {
    expect(kithCampaignName(`${'a'.repeat(99)}😀`)).toBe('a'.repeat(99))
    expect(kithCampaignName(`${'a'.repeat(99)} b`)).toBe('a'.repeat(99))
  })
})
