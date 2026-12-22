import { describe, expect, test } from 'bun:test'
import {
  bundleFindings,
  type IslandState,
  needlessScrollFindings,
  timingFindings,
  totalsOf,
  type ScrollState,
  unsettledReason
} from '../src/playwright'

const island = (over: Partial<IslandState> = {}): IslandState => ({
  client: 'load',
  component: 'Nav',
  ssr: false,
  standin: false,
  skipped: false,
  onScreen: true,
  mediaMatches: true,
  ...over
})
const settled = { ready: true, islands: [], skeleton: false, busy: false }

describe('unsettledReason', () => {
  test('a settled page', () => {
    expect(unsettledReason({ ...settled, islands: [island()] })).toBe('')
  })

  test('loading, unmounted islands, skeletons, busy regions', () => {
    expect(unsettledReason({ ...settled, ready: false })).toBe('the document is still loading')
    expect(unsettledReason({ ...settled, islands: [island({ ssr: true })] })).toBe(
      'unmounted island(s): Nav'
    )
    expect(
      unsettledReason({ ...settled, islands: [island({ standin: true, component: 'Sheet' })] })
    ).toBe('unmounted island(s): Sheet')
    expect(unsettledReason({ ...settled, skeleton: true })).toBe(
      'a loading skeleton is still showing'
    )
    expect(unsettledReason({ ...settled, busy: true })).toBe('a region is still busy')
  })

  test('islands whose condition holds are waited on', () => {
    for (const client of ['load', 'idle', 'only', 'visible', 'media'])
      expect(unsettledReason({ ...settled, islands: [island({ ssr: true, client })] })).toBe(
        'unmounted island(s): Nav'
      )
  })

  test('islands a reader has not reached yet are not waited on', () => {
    const waitingOn = [
      island({ ssr: true, client: 'interaction' }),
      island({ ssr: true, client: 'visible', onScreen: false }),
      island({ ssr: true, skipped: true }),
      island({ ssr: true, client: 'media', mediaMatches: false }),
      island({ ssr: true, client: 'custom' })
    ]
    expect(unsettledReason({ ...settled, islands: waitingOn })).toBe('')
  })
})

describe('needlessScrollFindings', () => {
  const footer = { position: 'static', bottom: 800, room: 0 }
  const short: ScrollState = {
    viewportHeight: 800,
    scrollHeight: 800,
    footer,
    mainRoom: 300
  }
  const long: ScrollState = {
    ...short,
    scrollHeight: 2400,
    footer: { ...footer, bottom: 2400 },
    mainRoom: 120
  }

  test('a short page with its footer at the foot holds, whatever its room', () => {
    expect(needlessScrollFindings(short)).toEqual([])
  })

  test('a long page with its blocks’ padding above the footer holds', () => {
    expect(needlessScrollFindings(long)).toEqual([])
    expect(needlessScrollFindings({ ...long, mainRoom: 160 })).toEqual([])
  })

  test('more room above the footer than the page may leave', () => {
    const roomy = { ...long, mainRoom: 958 }
    expect(needlessScrollFindings(roomy)).toEqual([
      'the page scrolls 1600px with 958px of nothing above the footer'
    ])
    expect(needlessScrollFindings(roomy, { room: 1000 })).toEqual([])
  })

  test('a page that would fit the screen without its room', () => {
    expect(needlessScrollFindings({ ...long, scrollHeight: 840, mainRoom: 100 })).toEqual([
      'the page scrolls 40px with 100px of nothing above the footer'
    ])
    // Nor is the foot any page has such room, nor what a site allows.
    expect(
      needlessScrollFindings({ ...long, scrollHeight: 840, mainRoom: 300 }, { room: 300 })
    ).toEqual([])
    expect(needlessScrollFindings({ ...long, scrollHeight: 840, mainRoom: 48 })).toEqual([])
  })

  test('a page that fills the window by design is held to its footer alone', () => {
    const live = { ...long, mainRoom: 700 }
    expect(needlessScrollFindings(live, { room: false })).toEqual([])
    expect(
      needlessScrollFindings(
        { ...live, footer: { ...footer, position: 'sticky' } },
        { room: false }
      )
    ).toEqual(['the footer is sticky: it belongs in the flow'])
  })

  test('a page that scrolls only over the foot of its footer', () => {
    const padded = { ...long, scrollHeight: 802, mainRoom: 40, footer: { ...footer, room: 88 } }
    expect(needlessScrollFindings(padded)).toEqual([
      'the page scrolls 2px, only over the 88px of nothing at the foot of its footer'
    ])
    expect(needlessScrollFindings({ ...padded, scrollHeight: 840 })).toEqual([])
  })

  test('a short page whose footer floats above the foot', () => {
    expect(needlessScrollFindings({ ...short, footer: { ...footer, bottom: 600 } })).toEqual([
      "a short page's footer ends at 600px, not the foot of the screen (800px)"
    ])
  })

  test('a fixed or sticky footer', () => {
    expect(needlessScrollFindings({ ...short, footer: { ...footer, position: 'fixed' } })).toEqual([
      'the footer is fixed: it belongs in the flow'
    ])
  })

  test('no footer, no footer findings', () => {
    expect(needlessScrollFindings({ ...short, footer: null })).toEqual([])
    expect(needlessScrollFindings({ ...long, footer: null, mainRoom: 600 })).toEqual([
      'the page scrolls 1600px with 600px of nothing above its end'
    ])
  })
})

describe('totalsOf', () => {
  test('counts each chunk under the prefix once, by its uncompressed size', () => {
    const totals = totalsOf([
      { name: 'https://site.example/_astro/client.ab12.js', size: 1000 },
      { name: 'https://site.example/_astro/client.ab12.js', size: 1000 },
      { name: 'https://site.example/_astro/Nav.cd34.js', size: 3000 },
      { name: 'https://site.example/_astro/site.css', size: 9000 },
      { name: 'https://site.example/sw.js', size: 9000 }
    ])
    expect(totals).toEqual({
      count: 2,
      bytes: 4000,
      names: ['client.ab12.js', 'Nav.cd34.js'],
      largest: 3000
    })
  })

  test('reads another prefix', () => {
    const totals = totalsOf([{ name: 'https://s.example/assets/a-1.js', size: 5 }], '/assets/')
    expect(totals.names).toEqual(['a-1.js'])
  })
})

describe('bundleFindings', () => {
  const totals = {
    count: 3,
    bytes: 300 * 1024,
    names: ['client-1.js', 'chassis-2.js', 'Map-3.js'],
    largest: 200 * 1024
  }

  test('holds within every limit', () => {
    expect(
      bundleFindings(totals, {
        maxBytes: 400 * 1024,
        maxLargest: 256 * 1024,
        maxCount: 3,
        forbidden: ['guides-']
      })
    ).toEqual([])
  })

  test('names each limit broken and each forbidden chunk loaded', () => {
    expect(
      bundleFindings(totals, {
        maxBytes: 100 * 1024,
        maxLargest: 100 * 1024,
        maxCount: 2,
        forbidden: ['chassis-', /^Map-/]
      })
    ).toEqual([
      '300 KB of JavaScript, over the 100 KB budget',
      'a 200 KB chunk, over the 100 KB budget for one',
      '3 chunks, over the budget of 2',
      'loads chassis-2.js, which it must never load',
      'loads Map-3.js, which it must never load'
    ])
  })

  test('a capture that saw no chunk is a finding, never a pass', () => {
    expect(bundleFindings({ count: 0, bytes: 0, names: [], largest: 0 }, {})).toEqual([
      'no chunks under the assets prefix: measure a production build, with the right prefix'
    ])
  })
})

describe('timingFindings', () => {
  test('names each timing over its budget; an LCP never reported is not one', () => {
    const timings = { ttfb: 120, domContentLoaded: 900, load: 2100.4, lcp: null }
    expect(timingFindings(timings, { ttfb: 200, load: 2000, lcp: 10 })).toEqual([
      'load took 2100 ms, over the 2000 ms budget'
    ])
  })
})
