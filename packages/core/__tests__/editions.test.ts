import { describe, expect, test } from 'bun:test'
import { brokenErrata, type ErrataLedger, errataFor } from '../src/index'

describe('errata ledger', () => {
  const ledger: ErrataLedger = {
    about: 'Corrections to Lantern Hollow, in our words.',
    sources: [
      {
        id: 'e1',
        title: 'Errata 1',
        corrects: 'Core',
        date: '2025-03-01',
        url: 'https://x.test/1'
      },
      { id: 'e2', title: 'Errata 2', corrects: 'Core', date: '2026-03-01', url: 'https://x.test/2' }
    ],
    entries: [
      { errata: 'e1', collection: 'wardens', slug: 'ash-warden', status: 'in-srd', note: 'HP' },
      {
        errata: 'e2',
        collection: 'wardens',
        slug: 'ash-warden',
        status: 'not-in-srd',
        note: 'Bell'
      },
      { errata: 'e3', collection: 'wardens', slug: 'nobody', status: 'in-srd', note: 'Gone' }
    ]
  }
  test('look up newest first, and find broken entries', () => {
    expect(errataFor(ledger, 'wardens', 'ash-warden').map(e => e.source.id)).toEqual(['e2', 'e1'])
    const exists = (_: string, slug: string): boolean => slug === 'ash-warden'
    expect(brokenErrata(ledger, exists)).toEqual([
      'e3 (no such errata source)',
      'e3 -> wardens/nobody'
    ])
  })
})
