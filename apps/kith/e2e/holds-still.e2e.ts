import { expect, type Locator, type Page, test } from '@playwright/test'
import { plan } from './lantern'

/**
 * Nothing already on the page moves when its data lands or a button is pressed.
 * Every answer is invented here and held until `release`, so a test can read the
 * page as a visitor first sees it and again once everything is in.
 */
const ASH = { id: '2', name: 'Ash', avatarUrl: null }
const SIGNED_IN = {
  signedIn: true,
  user: ASH,
  discord: true,
  organiser: false,
  server: 'member',
  invite: null,
  runsTable: true,
  circlesRun: 2
}
const NEXT = 4_070_908_800
const CARD = {
  slug: 'lantern-road',
  name: 'The Lantern Road',
  state: 'RUNNING',
  open: false,
  system: 'Lanternfall',
  tagline: 'Walk softly, carry a lamp.',
  description: null,
  url: '/games/lantern-road',
  imageUrl: null,
  logoUrl: null,
  next: NEXT,
  players: 4,
  capacity: 5
}
const circle = (id: string) => ({
  id,
  name: `Circle ${id}`,
  slug: id,
  timezone: 'Europe/London',
  role: 'owner',
  staging: false,
  connected: true
})

/** Answers Kith's API from `answers`, by path; all but the session wait for `release`. */
async function answer(page: Page, answers: Record<string, unknown>): Promise<() => void> {
  let release = () => {}
  const gate = new Promise<void>(done => {
    release = done
  })
  await page.route(/\/(api\/v1|console\/me)\//, async route => {
    const path = new URL(route.request().url()).pathname
    if (path !== '/api/v1/session') await gate
    await (path in answers
      ? route.fulfill({ json: answers[path] })
      : route.fulfill({ status: 404, json: { error: { code: 'not_found', message: 'None.' } } }))
  })
  return release
}

/** Where each stands on the page, to the pixel, once its fonts are in. */
const places = (...parts: Locator[]) =>
  Promise.all(
    parts.map(async part => {
      // In words: this workspace's types have no DOM.
      await part.page().evaluate('document.fonts.ready.then(() => true)')
      const box = await part.boundingBox()
      return box && [box.x, box.y, box.width].map(Math.round)
    })
  )

test('the front page’s words stay put when the campaigns arrive', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': { signedIn: false },
    '/api/v1/directory/campaigns': { asOf: 0, campaigns: [CARD] }
  })
  await page.goto('/')
  const words = [page.locator('.front-words'), page.locator('h1')]
  await words[1]?.waitFor()
  const before = await places(...words)
  release()
  await page.locator('.front-lanes').waitFor()
  expect(await places(...words)).toEqual(before)
})

const SESSION = {
  sessionId: 'lantern-road-s4',
  title: 'The Lantern Road — Session 4',
  startsAt: NEXT,
  endsAt: NEXT + 14_400,
  day: '2099-01-01',
  dayLabel: 'Thursday, January 1',
  state: 'SCHEDULED',
  location: 'The Old Pier',
  campaignId: 'lantern-road',
  rosterSize: 5,
  tally: { in: 3, out: 0, maybe: 1, noReply: 1 },
  quorum: { rule: 'count', required: 3, saidIn: 3, roster: 5, met: true, confirmed: false },
  inJeopardy: false,
  mine: true,
  canAnswer: true,
  myIntent: 'in',
  circleId: 'a',
  role: 'player'
}
const HOME = {
  ...CARD,
  kind: 'campaign',
  label: 'Lanternfall',
  pitch: null,
  lead: null,
  soundUrl: null,
  mine: true
}

test('home leads with the next session, in place from the moment it is drawn', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/api/v1/agenda': { asOf: 0, rows: [SESSION] },
    '/api/v1/homes': { asOf: 0, games: [HOME] }
  })
  await page.goto('/')
  await page.locator('.site-header').waitFor()
  // Its room is held, in soft bars, until every answer is in.
  await expect(page.locator('.halves-main')).toHaveAttribute('data-waiting', 'held')
  await expect(page.locator('main h1')).toHaveText('')
  await expect(page.locator('.ghost-card')).toHaveCount(3)
  release()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Lantern Road')
  const lead = page.locator('.next-session')
  await expect(lead).toContainText('Session 4, The Old Pier')
  await expect(lead).toContainText('3 in, 1 maybe, 1 to answer')
  await expect(lead.getByRole('button', { name: 'In', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  await expect(page.locator('st-ghost')).toHaveCount(0)
})

test('home counts silence as in where the campaign does', async ({ page }) => {
  const quorum = { ...SESSION.quorum, rule: 'unanimous', required: null, saidOut: 0 }
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/api/v1/agenda': { asOf: 0, rows: [{ ...SESSION, quorum, myIntent: null }] },
    '/api/v1/homes': { asOf: 0, games: [HOME] }
  })
  release()
  await page.goto('/')
  const lead = page.locator('.next-session')
  await expect(lead).toContainText('Everyone’s counted as coming')
  await expect(lead).not.toContainText('to answer')
  await expect(lead.getByRole('button', { name: 'I can’t make it' })).toBeVisible()
})

test('home with nothing on is called Home', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/api/v1/agenda': { asOf: 0, rows: [] },
    '/api/v1/homes': { asOf: 0, games: [HOME] }
  })
  release()
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home')
})

const CAMPAIGN = {
  '/api/v1/session': SIGNED_IN,
  '/api/v1/me': { user: ASH, circles: [circle('a'), circle('b')] },
  '/api/v1/me/tables': {
    tables: [
      {
        id: 'lantern-road',
        circleId: 'a',
        name: 'The Lantern Road',
        state: 'RUNNING',
        role: 'gm'
      }
    ]
  }
}

test('a campaign’s head and its tabs are drawn once', async ({ page, isMobile }) => {
  const release = await answer(page, {
    ...CAMPAIGN,
    '/api/v1/me/inbox': {
      asOf: 0,
      items: [
        { kind: 'survey', id: 's', at: 0, circleId: 'a', table: null, surveyId: 's', title: 'Hi' }
      ]
    }
  })
  await page.goto('/tables/lantern-road/roster')
  const last = page
    .getByRole('navigation', { name: 'Campaign', exact: true })
    .getByRole('link')
    .last()
  const parts = [
    page.getByRole('navigation', { name: 'Main' }).getByRole('link').last(),
    page.getByRole('link', { name: 'Open its page' }),
    // On a phone they are under a name never seen here, whose lines aren't known, and come in with it.
    ...(isMobile ? [] : [last])
  ]
  await page.getByRole('link', { name: 'Open its page' }).waitFor()
  await expect(last).toBeVisible({ visible: !isMobile })
  // Its own tabs take the dashboard's place; its head has the way back.
  await expect(page.getByRole('navigation', { name: 'Dashboard' })).toHaveCount(0)
  const before = await places(...parts)
  release()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await expect(last).toBeVisible()
  expect(await places(...parts)).toEqual(before)
})

test('a page shows its parts and the footer once every answer is in, not one by one', async ({
  page
}) => {
  const release = await answer(page, {
    ...CAMPAIGN,
    '/api/v1/me/inbox': { asOf: 0, items: [] }
  })
  // Two answers come long before the rest.
  for (const path of ['/api/v1/me', '/api/v1/me/tables'] as const)
    await page.route(`**${path}`, route => route.fulfill({ json: CAMPAIGN[path] }))
  await page.goto('/tables')
  const footer = page.locator('st-footer.site-footer')
  const row = page.locator('.table-list-name')
  await expect(page.getByRole('heading', { name: 'Campaigns you run' })).toBeVisible()
  await expect(row).toBeAttached()
  await expect(row).toBeHidden()
  await expect(footer).toBeHidden()
  await expect(page.locator('.halves-main[data-waiting]')).toHaveAttribute('aria-busy', 'true')
  release()
  await expect(row).toBeVisible()
  await expect(footer).toBeVisible()
  await expect(page.locator('.halves-main[data-waiting]')).toHaveCount(0)
})

test('a campaign’s next tab waits for its own answers too', async ({ page }) => {
  let release = () => {}
  const gate = new Promise<void>(done => {
    release = done
  })
  const all = await answer(page, CAMPAIGN)
  all()
  await page.goto('/tables/lantern-road/record')
  const inside = page.locator('.halves-main')
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  await page.route('**/api/v1/**', async route => {
    await gate
    await route.fallback()
  })
  await page
    .getByRole('navigation', { name: 'Campaign', exact: true })
    .getByRole('link', { name: 'Party' })
    .click()
  await expect(page).toHaveURL(/\/roster$/)
  await expect(inside).toHaveAttribute('data-waiting', 'held')
  await expect(page.locator('st-footer.site-footer')).toBeHidden()
  release()
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('st-footer.site-footer')).toBeVisible()
})

test('a campaign opens on its Sessions with its plan in, and is there at once on the way back', async ({
  page
}) => {
  const release = await answer(page, {
    ...CAMPAIGN,
    '/api/v1/campaigns/lantern-road/plan': plan([]),
    '/api/v1/campaigns/lantern/places': { places: [] }
  })
  for (const path of ['/api/v1/me', '/api/v1/me/tables'] as const)
    await page.route(`**${path}`, route => route.fulfill({ json: CAMPAIGN[path] }))
  await page.goto('/tables/lantern-road')
  const inside = page.locator('.halves-main')
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await page.waitForTimeout(300)
  await expect(inside).toHaveAttribute('data-waiting', 'held')
  release()
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  await tabs.getByRole('link', { name: 'Reminders' }).click()
  await expect(page).toHaveURL(/\/reminders$/)
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  // Every frame from here on: a page read before is never drawn waiting.
  await page.evaluate(`
    window.blank = 0
    const look = () => {
      if (document.querySelector('[data-waiting]')) window.blank++
      requestAnimationFrame(look)
    }
    look()
  `)
  await tabs.getByRole('link', { name: 'Sessions' }).click()
  await expect(page).toHaveURL(/\/lantern-road$/)
  await page.waitForTimeout(300)
  expect(await page.evaluate('window.blank')).toBe(0)
})

test('an answer that never comes holds a page only so long', async ({ page }) => {
  await answer(page, CAMPAIGN)
  for (const path of ['/api/v1/me', '/api/v1/me/tables'] as const)
    await page.route(`**${path}`, route => route.fulfill({ json: CAMPAIGN[path] }))
  await page.goto('/tables')
  await expect(page.getByRole('link', { name: 'The Lantern Road' })).toBeVisible({
    timeout: 10_000
  })
  // What is in shows, and the page still says there is more to come.
  await expect(page.locator('.halves-main')).toHaveAttribute('data-waiting', 'late')
  await expect(page.locator('st-footer.site-footer')).toBeVisible()
})

test('on a second visit the header is right before Kith says who is here', async ({ page }) => {
  const first = await answer(page, CAMPAIGN)
  first()
  await page.goto('/about')
  await expect(page.locator('st-account-menu, .account-menu').first()).toBeVisible()
  await expect
    .poll(() => page.evaluate("Number(localStorage.getItem('kith.account-width'))"))
    .toBeGreaterThan(0)
  let say = () => {}
  const said = new Promise<void>(done => {
    say = done
  })
  await page.route('**/api/v1/session', async route => {
    await said
    await route.fulfill({ json: SIGNED_IN })
  })
  await page.reload()
  const last = page.getByRole('navigation', { name: 'Main' }).getByRole('link').last()
  const parts = [last, page.getByRole('heading', { level: 1 })]
  await last.waitFor()
  const before = await places(...parts)
  say()
  await expect(page.locator('st-footer.site-footer')).toBeVisible()
  expect(await places(...parts)).toEqual(before)
})

test('changing a campaign’s tab keeps the keyboard’s place and the page’s', async ({ page }) => {
  const release = await answer(page, CAMPAIGN)
  release()
  await page.setViewportSize({ width: 390, height: 260 })
  await page.goto('/tables/lantern-road/roster')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await expect(tabs).toHaveAttribute('data-more', /end/)
  // The page's words settle first: a font that lands late moves the page too.
  await page.evaluate('document.fonts.ready.then(() => true)')
  await page.evaluate('window.scrollTo(0, 60)')
  const record = tabs.getByRole('link', { name: 'Record' })
  await record.focus()
  const before = await page.evaluate('window.scrollY')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/record$/)
  await expect(record).toHaveAttribute('aria-current', 'page')
  await expect(record).toBeFocused()
  expect(await page.evaluate('window.scrollY')).toBe(before)
})

test('the open tab and the one the keyboard is on stay clear of the row’s faded edge', async ({
  page
}) => {
  const release = await answer(page, CAMPAIGN)
  release()
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/tables/lantern-road/reminders')
  // Longer words than ours, so a tab ends inside the row but under its fade.
  await page.addStyleTag({ content: '.table-tabs a { letter-spacing: 2px }' })
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  const open = tabs.getByRole('link', { name: 'Reminders' })
  await expect(open).toHaveAttribute('aria-current', 'page')
  const clear = async (link: Locator) => {
    const box = await link.boundingBox()
    return box !== null && box.x >= 48 && box.x + box.width <= 390 - 48
  }
  await expect.poll(() => clear(open)).toBe(true)
  await tabs.getByRole('link', { name: 'Party' }).focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(tabs.getByRole('link', { name: 'Surveys' })).toBeFocused()
  await expect.poll(() => clear(tabs.getByRole('link', { name: 'Surveys' }))).toBe(true)
})

test('a campaign’s data landing leaves the tab the keyboard is on in sight', async ({ page }) => {
  const release = await answer(page, CAMPAIGN)
  // Seen here before, so its tabs stand before its name is in.
  await page.addInitScript(`localStorage.setItem('kith.heights', '{"name:lantern-road":35.2}')`)
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/tables/lantern-road/reminders')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  await tabs.getByRole('link', { name: 'Sessions' }).focus()
  await page.keyboard.press('Tab')
  const party = tabs.getByRole('link', { name: 'Party' })
  await expect(party).toBeFocused()
  release()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await page.evaluate('document.fonts.ready.then(() => true)')
  await expect(party).toBeInViewport({ ratio: 1 })
})

test('a player at their GM’s address goes to the campaign’s own page', async ({ page }) => {
  const release = await answer(page, { ...CAMPAIGN, '/api/v1/me/tables': { tables: [] } })
  release()
  await page.goto('/tables/lantern-road/roster')
  // The invented answers have no such page, so it goes on to the list of games.
  await expect(page).toHaveURL(/\/games(\/lantern-road|\?gone=true)?\/?$/)
})

test('Account draws its panels together', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/console/me/feeds': { links: [{ label: 'Everything', url: 'https://x.test/a' }], lag: '' },
    '/console/me/sites': { sites: [] },
    '/console/me/sign-ins': { attached: ['google'], elsewhere: false },
    '/api/v1/me/dms': { botDms: true },
    '/api/v1/me/email-reminders': { emailReminders: false, address: 'ash@example.test' },
    '/api/v1/me/tokens': { tokens: [] }
  })
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await expect(page.locator('main .panel:not(.ghost-row)')).toHaveCount(0)
  await expect(page.locator('.ghost-row')).toHaveCount(3)
  release()
  await expect(page.getByRole('heading', { name: 'Leave Kith.town' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'API tokens' })).toBeVisible()
})

test('I can’t make it changes the button’s words and moves nothing', async ({ page }) => {
  const row = {
    sessionId: 's1',
    title: 'The Lantern Road, session 5',
    startsAt: NEXT,
    endsAt: NEXT + 14_400,
    day: '2099-01-01',
    dayLabel: 'Thursday 1 January',
    state: 'SCHEDULED',
    location: 'The Back Room',
    campaignId: 'lantern-road',
    rosterSize: 4,
    tally: { in: 0, out: 0, maybe: 0, noReply: 4 },
    quorum: {
      rule: 'unanimous',
      required: null,
      saidIn: 0,
      roster: 4,
      met: true,
      confirmed: false,
      state: 'SCHEDULED',
      slipped: false
    },
    inJeopardy: false,
    mine: true,
    canAnswer: true,
    myIntent: null as string | null,
    circleId: 'a',
    role: 'player'
  }
  const home = {
    kind: 'campaign',
    slug: 'lantern-road',
    listing: {
      kind: 'campaign',
      id: 'lantern-road',
      name: 'The Lantern Road',
      state: 'RUNNING',
      visibility: 'public',
      open: false,
      game: null,
      tagline: null,
      pitch: null,
      heroUrl: null,
      logoUrl: null,
      system: null,
      soundUrl: null,
      lead: null,
      capacity: 5,
      taken: 4,
      waitlist: 0,
      interested: 0,
      when: { startsAt: null, endsAt: null, intervalWeeks: 2 },
      where: null,
      mine: null,
      held: false,
      invite: null,
      channelUrl: null,
      circle: { id: 'a', name: 'Circle a', slug: 'circle-a' }
    },
    member: true,
    canEdit: false,
    roster: [],
    upcoming: [row],
    past: [],
    canName: false,
    calendarUrl: null,
    links: [],
    pages: []
  }
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/api/v1/homes/lantern-road': { asOf: 0, home },
    '/api/v1/sessions/s1/rsvp': {}
  })
  release()
  // The Worker reads its database for this page, which is empty here: the app alone is enough.
  await page.route('**/games/lantern-road', async route =>
    route.fulfill({ response: await route.fetch({ url: new URL('/inbox', page.url()).href }) })
  )
  await page.goto('/inbox')
  await page.goto('/games/lantern-road')
  const next = page.locator('.next-up')
  const parts = [page.getByRole('heading', { level: 1 }), next, next.locator('st-button')]
  await expect(next.getByText('I can’t make it')).toBeVisible()
  const before = await places(...parts)
  Object.assign(row, { myIntent: 'out', inJeopardy: true, state: 'JEOPARDY' })
  await next.locator('st-button').click()
  await expect(next.getByText('Actually, I can')).toBeVisible()
  await expect(next.getByText('You can’t make it')).toBeVisible()
  expect(await places(...parts)).toEqual(before)
})

const AT_HOME = {
  ...CAMPAIGN,
  '/api/v1/agenda': { asOf: 0, rows: [SESSION] },
  '/api/v1/homes': { asOf: 0, games: [HOME] },
  '/api/v1/me/inbox': { asOf: 0, items: [] },
  '/api/v1/campaigns/lantern-road/plan': plan([])
}

/** A name that takes three lines on a phone. */
const LONG = 'The Long and Winding Lantern Road to the Old Pier and Back Again'
const LONG_NAMED = {
  ...AT_HOME,
  '/api/v1/me/tables': {
    tables: [{ id: 'lantern-road', circleId: 'a', name: LONG, state: 'RUNNING', role: 'gm' }]
  },
  '/api/v1/homes': { asOf: 0, games: [{ ...HOME, name: LONG }] }
}
const FREE = { ...AT_HOME, '/api/v1/agenda': { asOf: 0, rows: [] } }

for (const [path, held, answers = AT_HOME] of [
  ['/', ['.halves-head', '.side-parts', '.halves-main']],
  ['/', ['h1', '.side-parts', '.halves-main'], FREE],
  ['/', ['.side-parts', '.halves-main'], LONG_NAMED],
  ['/tables/lantern-road', ['.table-tabs a:last-child', '.halves-main'], LONG_NAMED],
  ['/coc', ['.halves-side', '.halves-main']],
  ['/agenda', ['.table-tabs a:last-child', '.side-parts', '.halves-main', '.st-stands']],
  ['/account', ['.table-tabs a:last-child', '.side-parts', '.halves-main', 'p.st-stands']],
  ['/tables/lantern-road', ['.table-tabs a:last-child', '.side-parts', '.halves-main']]
] as const)
  test(`${path}${answers === FREE ? ' with nothing on' : answers === LONG_NAMED ? ' with a long name' : ''} is in its own colours and its own place before Kith says who is here`, async ({
    page
  }) => {
    const first = await answer(page, answers)
    first()
    await page.goto(path)
    const main = page.locator('.halves-main')
    await expect(main).toBeVisible()
    await expect(page.locator('[data-waiting]')).toHaveCount(0)
    // What the next visit is drawn from is kept a frame after the page shows.
    await page.evaluate(
      'new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))'
    )
    let say = () => {}
    const said = new Promise<void>(done => {
      say = done
    })
    await page.route(/\/(api\/v1|console\/me)\//, async route => {
      await said
      await route.fallback()
    })
    await page.reload()
    await expect(main).toHaveAttribute('data-waiting', 'held')
    await expect(page.locator('.site-header')).toHaveAttribute('data-st-mode', 'dark')
    // The bars wait half a second, so a quick page never shows them.
    const bars = page.locator('.st-ghosts st-ghost').first()
    await expect(bars).toBeVisible()
    const parts = held.map(part => page.locator(part).first())
    const before = await places(...parts)
    say()
    await expect(page.locator('[data-waiting]')).toHaveCount(0)
    await expect(page.locator('st-ghost')).toHaveCount(0)
    expect(await places(...parts)).toEqual(before)
  })
