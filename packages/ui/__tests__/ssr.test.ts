import { describe, expect, test } from 'bun:test'
import { elementMarkup, renderElement, renderToString } from '../src/kith/ssr'

describe('server rendering', () => {
  test('refuses an element nothing here defines, rather than an empty tag', async () => {
    expect(renderElement('st-nowhere', {})).rejects.toThrow('kithtown/kith/ui/ssr')
    expect(renderToString('<p><st-nowhere></st-nowhere></p>')).rejects.toThrow('st-nowhere')
  })

  test('fills each element’s shadow root with declarative Shadow DOM', async () => {
    const out = await renderToString('<st-state kind="not-found"></st-state>')
    expect(out).toContain('shadowrootmode="open"')
    expect(out).toContain('Page not found')
  })

  test('a citation line renders its slots and separators, its printings left in the page', async () => {
    const out = await renderToString(
      '<st-citation printings="2"><a slot="printing-1" href="/core/">Core p.12</a><span slot="printing-2">Errata p.3</span></st-citation>'
    )
    expect(out).toContain('<slot name="printing-1">')
    expect(out).toContain('<slot name="printing-2">')
    expect(out).toContain('part="separator"')
    expect(out).toContain('<a slot="printing-1" href="/core/">Core p.12</a>')
  })

  test('renders nested elements: the footer’s stamps', async () => {
    const out = await renderToString('<st-footer><a href="/about/">About</a></st-footer>')
    expect(out).toContain('st-kithtown-stamp')
    expect(out).toContain('https://dev.kith.town')
    expect(out).toContain('st-jrvs-works-stamp')
    expect(out).toContain('https://jrvs.works')
    expect(out.indexOf('https://dev.kith.town')).toBeLessThan(out.indexOf('https://jrvs.works'))
  })

  test('elementMarkup writes properties as attributes: kebab names, JSON for data, bare true, no false', () => {
    expect(
      elementMarkup('st-account-menu', {
        name: 'Say "hi"',
        signInHref: '/auth/discord',
        unavailable: false,
        open: true,
        stats: [{ label: 'HP', value: 6 }]
      })
    ).toBe(
      '<st-account-menu name="Say &quot;hi&quot;" sign-in-href="/auth/discord" open stats="[{&quot;label&quot;:&quot;HP&quot;,&quot;value&quot;:6}]"></st-account-menu>'
    )
  })

  test('the sign-in page renders on the server without throwing', async () => {
    const out = await renderElement('st-sign-in', { site: 'Kith.town' })
    expect(out).toContain('<st-sign-in')
  })

  test('renderElement does not render already-rendered content a second time', async () => {
    const card = await renderElement('st-entity-card', {
      name: 'Tinker',
      href: '/callings/tinker/'
    })
    const out = await renderElement('st-box', {}, card)
    expect(out.match(/shadowrootmode/g)?.length).toBe(2)
  })

  test('a tabs’ selected panel from the markup survives server rendering', async () => {
    const out = await renderElement(
      'st-tabs',
      {},
      '<st-tab-panel label="A">a</st-tab-panel><st-tab-panel label="B" selected>b</st-tab-panel>'
    )
    expect(out).not.toMatch(/<st-tabs[^>]*selected/)
  })

  test('a server-rendered footer shows its links', async () => {
    const out = await renderElement('st-footer', {}, '<a href="/about/">About</a>')
    expect(out).not.toMatch(/<nav[^>]*hidden/)
  })

  test('renderElement renders one element with its content', async () => {
    const out = await renderElement(
      'st-stat-block',
      { stats: [{ label: 'HP', value: 6 }] },
      '<p>More</p>'
    )
    expect(out).toContain('<dt part="stat-label"><!--lit-part-->HP<!--/lit-part--></dt>')
    expect(out).toContain('<p>More</p>')
  })

  test('a tab list renders on the server, with written tabs as a tab row', async () => {
    const drawn = await renderElement('st-tab-list', { label: 'View' })
    expect(drawn).not.toContain('role="tablist"')
    const tab = await renderElement(
      'st-tab',
      { selected: true, role: 'tab', ariaSelected: 'true', tabindex: 0 },
      'One'
    )
    expect(tab).toMatch(/<st-tab[^>]*role="tab"[^>]*aria-selected="true"/)
    const written = await renderElement('st-tab-list', { label: 'View', written: true }, tab)
    expect(written).toContain('role="tablist"')
    expect(written).toContain('<slot>')
  })

  test('the new elements render on the server', async () => {
    const reply = await renderElement('st-discord-reply', {
      author: 'Bot',
      reply: { command: '/x', accent: 1, blocks: [{ kind: 'text', content: '**hi**' }] }
    })
    expect(reply).toContain('<strong>')
    const toggle = await renderElement('st-theme-toggle', {})
    expect(toggle).toContain('aria-hidden="true"')
    const tools = await renderElement('st-backup-tools', { noun: 'characters', count: 1 })
    expect(tools).toContain('Export all')
  })
})

describe('campaign pieces on the server', () => {
  test('the slots attribute hides only the empty parts, and no rail means one column', async () => {
    const page = await renderElement('st-campaign', { slots: 'default head' }, '<p>Main</p>')
    expect(page).not.toContain('class="body has-rail"')
    expect(page).toMatch(/<aside[^>]*hidden/)
  })

  test('without the slots attribute nothing is hidden', async () => {
    const page = await renderElement('st-campaign', {}, '<p>Main</p>')
    expect(page).toContain('class="body has-rail"')
    expect(page).not.toContain('<main')
  })

  test('a share renders its answer checked, its link filled and a filled qr slot shown', async () => {
    const out = await renderElement(
      'st-share',
      {
        value: 'link',
        url: 'https://example.test/x',
        slots: 'qr',
        choices: [
          { value: 'private', label: 'Only me' },
          { value: 'link', label: 'Anyone with the link' }
        ]
      },
      '<svg slot="qr"></svg>'
    )
    const radios = [...out.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map(([tag]) => tag)
    expect(radios).toHaveLength(2)
    expect(radios[0]).not.toMatch(/\bchecked\b/)
    expect(radios[1]).toMatch(/\bchecked\b/)
    expect(out).toMatch(
      /part="url"[^>]*value="https:\/\/example\.test\/x"|value="https:\/\/example\.test\/x"[^>]*part="url"/
    )
    expect(out).toContain('class="qr filled"')
  })
})

describe('sheet pieces on the server', () => {
  test('the slots attribute hides only the empty parts', async () => {
    const sheet = await renderElement('st-sheet', { slots: 'default head pages' }, '<p>Page</p>')
    expect(sheet).toMatch(/<aside[^>]*hidden/)
    expect(sheet).toMatch(/part="stats"[^>]*hidden/)
    expect(sheet).not.toMatch(/part="pages"[^>]*hidden/)
    const row = await renderElement('st-stat-row', { slots: 'default' }, '<span>HP</span>')
    expect(row).toMatch(/part="end"[^>]*hidden/)
  })
})

describe('the live dashboard on the server', () => {
  test('the slots attribute hides the regions and parts it was given nothing for', async () => {
    const live = await renderElement('st-live', { slots: 'default bar side' }, '<p>Main</p>')
    expect(live).toMatch(/part="bottom"[^>]*hidden/)
    expect(live).not.toMatch(/part="side"[^>]*hidden/)
    expect(live).toMatch(/part="strip"[^>]*hidden/)
    expect(live).not.toMatch(/part="bar"[^>]*hidden/)
  })
})

describe('the live dashboard on the server, tabs', () => {
  test('draws its own tabs unless the slots name a site tab row', async () => {
    const plain = await renderElement(
      'st-live',
      {},
      '<p>Main</p><section slot="side">Seats</section>'
    )
    expect(plain).toContain('role="tab"')
    const own = await renderElement('st-live', { slots: 'default side tabs' }, '<p>Main</p>')
    expect(own).not.toContain('role="tab"')
  })
})
