import { expect, type Locator, type Page, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { plan } from './lantern'
import { plainPages } from './stand-in'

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
  url: '/campaigns/lantern-road',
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
  connected: true
})

/** Answers Kith's API from `answers`, by path; all but the session wait for `release`. */
async function answer(page: Page, answers: Record<string, unknown>): Promise<() => void> {
  let release = () => {}
  const gate = new Promise<void>(done => {
    release = done
  })
  await plainPages(page)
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
  await page.locator('.front-wall').waitFor()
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
  quorum: {
    rule: 'count',
    required: 3,
    saidIn: 3,
    saidOut: 0,
    roster: 5,
    met: true,
    confirmed: false
  },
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
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Thu, Jan 1, 12:00 AM')
  await expect(page.locator('.halves-head').getByRole('link')).toHaveText('The Lantern Road')
  const lead = page.locator('.next-session')
  await expect(lead).toContainText('Session 4')
  await expect(lead).toContainText('The Old Pier')
  await expect(lead).toContainText('3 coming, 1 maybe, 1 to answer')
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

/** Its page as its GM hears it, called `name`. */
const pageOf = (name: string) => ({
  asOf: 0,
  home: {
    ...CAMPAIGN_HOME,
    listing: { ...CAMPAIGN_HOME.listing, name },
    canEdit: true,
    canName: true
  }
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
  },
  '/api/v1/homes/lantern-road': pageOf('The Lantern Road')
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
  await page.goto('/campaigns/lantern-road/party')
  const tab = page
    .getByRole('navigation', { name: 'Campaign', exact: true })
    .getByRole('link', { name: 'Sessions' })
  const back = page.locator('.halves-back')
  const parts = [
    page.getByRole('navigation', { name: 'Main' }).getByRole('link').last(),
    back,
    // On a phone they are under a name never seen here, whose lines aren't known, and come in with it.
    ...(isMobile ? [] : [tab])
  ]
  await back.waitFor()
  await expect(tab).toBeVisible({ visible: !isMobile })
  const before = await places(...parts)
  release()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await expect(tab).toBeVisible()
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
  await page.goto('/campaigns?show=run')
  const footer = page.locator('st-footer.site-footer')
  const row = page.locator('st-campaign-row')
  await expect(page.getByRole('heading', { level: 1, name: 'Campaigns' })).toBeVisible()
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
  await page.goto('/campaigns/lantern-road/sessions')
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
  await expect(page).toHaveURL(/\/party$/)
  await expect(inside).toHaveAttribute('data-waiting', 'held')
  await expect(page.locator('st-footer.site-footer')).toBeHidden()
  release()
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  await expect(page.locator('st-footer.site-footer')).toBeVisible()
})

test('a campaign opens on its Overview with its plan in, and is there at once on the way back', async ({
  page
}) => {
  const release = await answer(page, {
    ...CAMPAIGN,
    '/api/v1/campaigns/lantern-road/plan': plan([]),
    '/api/v1/campaigns/lantern-road/invite': { url: 'https://kith.example/invite/a' },
    '/api/v1/homes/lantern-road/conduct': { campaign: null, gms: [] },
    '/api/v1/homes/lantern-road/lines': { lines: [], mayRemove: true }
  })
  await page.route('**/api/v1/homes/lantern-road', route =>
    route.fulfill({ json: CAMPAIGN['/api/v1/homes/lantern-road'] })
  )
  await page.goto('/campaigns/lantern-road')
  const inside = page.locator('.halves-main')
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await page.waitForTimeout(300)
  await expect(inside).toHaveAttribute('data-waiting', 'held')
  release()
  await expect(inside).toHaveAttribute('aria-busy', 'false')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  // The address and the tab change first: the page left stays up until the new one is drawn.
  const drawn = (tab: string) => expect(inside.locator('> h2')).toHaveText(tab)
  await tabs.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await drawn('Settings')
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
  await tabs.getByRole('link', { name: 'Overview' }).click()
  await expect(page).toHaveURL(/\/lantern-road$/)
  await drawn('Overview')
  await page.waitForTimeout(300)
  expect(await page.evaluate('window.blank')).toBe(0)
})

test('an answer that never comes holds a page only so long', async ({ page }) => {
  await answer(page, CAMPAIGN)
  for (const path of ['/api/v1/me', '/api/v1/me/tables'] as const)
    await page.route(`**${path}`, route => route.fulfill({ json: CAMPAIGN[path] }))
  await page.goto('/campaigns?show=run')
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
  await page.goto('/campaigns/lantern-road/party')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  // The page's words settle first: a font that lands late moves the page too.
  await page.evaluate('document.fonts.ready.then(() => true)')
  await page.evaluate('window.scrollTo(0, 60)')
  const sessions = tabs.getByRole('link', { name: 'Sessions' })
  await sessions.focus()
  const before = await page.evaluate('window.scrollY')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/sessions$/)
  await expect(sessions).toHaveAttribute('aria-current', 'page')
  await expect(sessions).toBeFocused()
  expect(await page.evaluate('window.scrollY')).toBe(before)
})

test('the open tab and the one the keyboard is on stay clear of the row’s faded edge', async ({
  page
}) => {
  const release = await answer(page, CAMPAIGN)
  release()
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/campaigns/lantern-road/surveys')
  // Longer words than ours, so a tab ends inside the row but under its fade.
  await page.addStyleTag({ content: '.table-tabs a { letter-spacing: 4px }' })
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  const open = tabs.getByRole('link', { name: 'Surveys' })
  await expect(open).toHaveAttribute('aria-current', 'page')
  const clear = async (link: Locator) => {
    const box = await link.boundingBox()
    return box !== null && box.x >= 48 && box.x + box.width <= 390 - 48
  }
  await expect.poll(() => clear(open)).toBe(true)
  await tabs.getByRole('link', { name: 'Overview' }).focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(tabs.getByRole('link', { name: 'Sessions' })).toBeFocused()
  await expect.poll(() => clear(tabs.getByRole('link', { name: 'Sessions' }))).toBe(true)
})

test('a campaign’s data landing leaves the tab the keyboard is on in sight', async ({ page }) => {
  const release = await answer(page, CAMPAIGN)
  // Seen here before, so its tabs stand before its name is in.
  await page.addInitScript(`localStorage.setItem('kith.heights', '{"name:lantern-road":35.2}')`)
  await page.setViewportSize({ width: 390, height: 700 })
  await page.goto('/campaigns/lantern-road/settings')
  const tabs = page.getByRole('navigation', { name: 'Campaign', exact: true })
  await tabs.getByRole('link', { name: 'Overview' }).focus()
  await page.keyboard.press('Tab')
  const party = tabs.getByRole('link', { name: 'Party' })
  await expect(party).toBeFocused()
  release()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await page.evaluate('document.fonts.ready.then(() => true)')
  await expect(party).toBeInViewport({ ratio: 1 })
})

test('a player at their GM’s address goes to the campaign’s own page', async ({ page }) => {
  const release = await answer(page, {
    ...CAMPAIGN,
    '/api/v1/homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME }
  })
  release()
  await page.goto('/campaigns/lantern-road/settings')
  await expect(page).toHaveURL(/\/campaigns\/lantern-road$/)
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
})

test('Account draws its panels together', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/console/me/feeds': { links: [{ label: 'Everything', url: 'https://x.test/a' }], lag: '' },
    '/console/me/sites': { sites: [] },
    '/console/me/sign-ins': {
      attached: ['google'],
      elsewhere: false,
      has: { discord: true, google: true, email: null },
      own: 'google discord',
      fresh: true,
      google: true
    },
    '/api/v1/me/availability': { days: [], away: [], timezone: null },
    '/api/v1/me/dms': { botDms: true, always: false },
    '/api/v1/me/email-reminders': {
      emailReminders: false,
      address: 'ash@example.test',
      answered: false
    }
  })
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: 'Your account' })).toBeVisible()
  await expect(page.locator('main .panel:not(.ghost-row)')).toHaveCount(0)
  await expect(page.locator('.ghost-row')).toHaveCount(3)
  release()
  await expect(page.getByRole('heading', { name: 'Leave Kith.town' })).toBeVisible()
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
      saidOut: 0,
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
      tagline: null,
      pitch: null,
      heroUrl: null,
      logoUrl: null,
      system: null,
      soundUrl: null,
      lead: { id: 'm', name: 'Morgan', avatarUrl: null },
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
    upcoming: [row, { ...row, sessionId: 's2', startsAt: NEXT + 604_800, endsAt: NEXT + 619_200 }],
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
  await page.goto('/campaigns/lantern-road')
  const next = page.locator('.halves-main section').filter({ hasText: 'Next session' })
  const after = page.locator('.halves-main section').filter({ hasText: 'Upcoming sessions' })
  const parts = [page.getByRole('heading', { level: 1 }), next, next.locator('st-button'), after]
  await expect(next.getByText('I can’t make it')).toBeVisible()
  const before = await places(...parts)
  await expect(next.getByText('You’re down as coming')).toBeVisible()
  Object.assign(row, { myIntent: 'out', inJeopardy: true, state: 'JEOPARDY' })
  row.quorum.saidOut = 1
  await next.locator('st-button').click()
  await expect(next.getByText('I can make it')).toBeVisible()
  await expect(next.getByText('You can’t make it')).toBeVisible()
  await expect(next.getByText('Morgan knows, and will decide')).toBeVisible()
  await expect(next.getByText('You’re down as coming')).toBeHidden()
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
  '/api/v1/homes': { asOf: 0, games: [{ ...HOME, name: LONG }] },
  '/api/v1/homes/lantern-road': pageOf(LONG)
}
const FREE = { ...AT_HOME, '/api/v1/agenda': { asOf: 0, rows: [] } }

for (const [path, held, answers = AT_HOME] of [
  ['/', ['.halves-head', '.side-parts', '.halves-main']],
  ['/', ['h1', '.side-parts', '.halves-main'], FREE],
  ['/', ['.side-parts', '.halves-main'], LONG_NAMED],
  ['/campaigns/lantern-road', ['.table-tabs a:last-child', '.halves-main'], LONG_NAMED],
  ['/agenda', ['.halves-side a:last-child', '.halves-main', '.st-stands']],
  ['/account', ['.halves-side a:last-child', '.halves-main', 'p.st-stands']],
  ['/campaigns/lantern-road', ['.table-tabs a:last-child', '.halves-main']]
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

test('the page left is held over the next one, then let go', async ({ page }) => {
  const release = await answer(page, {
    '/api/v1/session': SIGNED_IN,
    '/api/v1/agenda': { asOf: 0, rows: [] }
  })
  // In words: this workspace's types have no DOM.
  await page.addInitScript(`
    window.holds = []
    new MutationObserver(() => holds.push(document.documentElement.hasAttribute('data-page-held')))
      .observe(document, { subtree: true, attributeFilter: ['data-page-held'] })
  `)
  await page.goto('/about')
  await page.locator('h1').waitFor()
  await page.locator('.site-header a[href="/agenda"]').click()
  release()
  await expect(page.locator('main [data-waiting="held"]')).toHaveCount(0)
  await expect.poll(() => page.evaluate('holds')).toEqual([true, false])
  // The bar is drawn on its own for that; its menu still opens over the page.
  await page.locator('st-account-menu.account-menu').click()
  await page.locator('.account-menu a[href="/account"]').click()
  await expect(page).toHaveURL(/\/account$/)
})
