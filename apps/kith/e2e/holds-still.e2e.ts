import { expect, type Locator, type Page, test } from '@playwright/test'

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
  await page.locator('.front-drift').waitFor()
  expect(await places(...words)).toEqual(before)
})

test('the dashboard’s menu and a table’s tabs are drawn once', async ({ page }) => {
  const release = await answer(page, {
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
    '/api/v1/me/inbox': {
      asOf: 0,
      items: [
        { kind: 'survey', id: 's', at: 0, circleId: 'a', table: null, surveyId: 's', title: 'Hi' }
      ]
    }
  })
  await page.goto('/tables/lantern-road/roster')
  const menu = page.getByRole('navigation', { name: 'Dashboard' }).getByRole('link')
  const parts = [
    menu.last(),
    menu.nth(1),
    page.getByRole('navigation', { name: 'Main' }).getByRole('link').last(),
    page.getByRole('link', { name: 'Open its page' }),
    page.getByRole('navigation', { name: 'Campaign', exact: true }).getByRole('link').last()
  ]
  await parts[4]?.waitFor()
  await expect(menu).toHaveCount(6)
  const before = await places(...parts)
  release()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' })).toBeVisible()
  await expect(page.locator('.dash-nav .dash-count')).toBeVisible()
  expect(await places(...parts)).toEqual(before)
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
  await expect(page.locator('main .panel')).toHaveCount(0)
  release()
  await expect(page.getByRole('heading', { name: 'You and Kith.town' })).toBeVisible()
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
      circle: { id: 'a', name: 'Circle a' }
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
