import { expect, test, type Route } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, failed, standIn } from './stand-in'

/** The words a page owes somebody when something is not theirs, not there or not sent. */
const game = (slug: string, name: string, mine: boolean, state = 'RUNNING') => ({
  kind: 'campaign',
  slug,
  name,
  state,
  label: null,
  tagline: null,
  pitch: null,
  imageUrl: null,
  logoUrl: null,
  lead: null,
  soundUrl: null,
  players: 2,
  capacity: 4,
  next: null,
  mine,
  open: false
})
const signedIn = (more: object = {}) => ({
  'GET /session': SIGNED_IN,
  'GET /me': { user: SIGNED_IN.user, circles: [] },
  'GET /homes': { asOf: 0, games: [] },
  'GET /agenda': { asOf: 1, rows: [] },
  'GET /me/inbox': { items: [] },
  'GET /me/tables': { tables: [] },
  ...more
})
const GONE = 'That page isn’t here, or only a campaign’s players can see it.'

test('a campaign that isn’t there says why the list opened instead', async ({ page }) => {
  await standIn(page, signedIn())
  await page.goto('/campaigns/no-such-road')
  await expect(page).toHaveURL(/\/campaigns\?gone=true$/)
  await expect(page.getByRole('status').filter({ hasText: GONE })).toBeVisible()
  await page.getByRole('link', { name: 'Campaigns', exact: true }).first().click()
  await expect(page.getByText(GONE)).toHaveCount(0)
})

test('leaving one only its players see isn’t said to be a wrong address', async ({ page }) => {
  let left = false
  await standIn(
    page,
    signedIn({
      'GET /homes/lantern-road': (route: Route) =>
        left
          ? route.fulfill({
              status: 404,
              json: { error: { code: 'not_found', message: 'No such campaign.' } }
            })
          : route.fulfill({ json: { asOf: 0, home: CAMPAIGN_HOME } }),
      'POST /campaigns/lantern-road/leave': (route: Route) => {
        left = true
        return route.fulfill({ json: { ok: true } })
      }
    })
  )
  await page.goto('/campaigns/lantern-road/party')
  await page.getByRole('button', { name: 'Leave campaign' }).click()
  await page.locator('st-confirm[open]').getByRole('button', { name: 'Leave campaign' }).click()
  await expect(page).toHaveURL(/\/campaigns$/)
  await expect(page.getByText(GONE)).toHaveCount(0)
})

test('the list of campaigns opens with your own', async ({ page }) => {
  await standIn(
    page,
    signedIn({
      'GET /homes': {
        asOf: 0,
        games: [
          game('marsh', 'Marshlight', false),
          game('road', 'The Lantern Road', true),
          game('old', 'Low Tide', true, 'CONCLUDED')
        ]
      }
    })
  )
  await page.goto('/campaigns')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Campaigns')
  const rows = page.locator('.halves-main .grid > *')
  const which = page.getByRole('navigation', { name: 'Which campaigns' })
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('The Lantern Road')
  await which.getByRole('link', { name: /^Others/ }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Marshlight')
  await which.getByRole('link', { name: /^Concluded/ }).click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('Low Tide')
})

const listing = (more: object) => ({
  'GET /homes/lantern-road': {
    asOf: 0,
    home: {
      ...CAMPAIGN_HOME,
      member: false,
      roster: [],
      listing: {
        ...CAMPAIGN_HOME.listing,
        mine: null,
        when: { startsAt: 1_800_000_000, endsAt: null, intervalWeeks: 2 },
        ...more
      }
    }
  }
})

const OUT = { 'GET /session': { signedIn: false } }
for (const [who, session, circle] of [
  ['signed out', OUT, 'More from Circle a'],
  ['signed in', {}, 'Part of Circle a']
] as const)
  test(`a public campaign tells a stranger ${who} whose it is and when it meets`, async ({
    page
  }) => {
    await standIn(page, signedIn({ ...listing({}), ...session }))
    await page.goto('/campaigns/lantern-road')
    await expect(page.getByRole('link', { name: circle })).toHaveAttribute('href', '/c/circle-a')
    await expect(page.locator('body')).toContainText(/Every other Friday.* (AM|PM) \S+/)
  })

test('one still forming names the day it is set to begin', async ({ page }) => {
  const when = { startsAt: 4_000_000_000, endsAt: null, intervalWeeks: null }
  await standIn(page, signedIn({ ...listing({ state: 'FORMING', when }), ...OUT }))
  await page.goto('/campaigns/lantern-road')
  await expect(page.locator('body')).toContainText(/\d, \d+:\d\d (AM|PM) \S+/)
})

test('a running one with every seat taken says so, not that it takes nobody', async ({ page }) => {
  await standIn(page, signedIn({ ...listing({ open: false, taken: 5, capacity: 5 }), ...OUT }))
  await page.goto('/campaigns/lantern-road')
  await expect(page.getByText('Full', { exact: true })).toBeVisible()
  await expect(page.getByText('Not accepting signups')).toHaveCount(0)
})

test('one that isn’t public keeps its day to itself', async ({ page }) => {
  await standIn(page, signedIn({ ...listing({ visibility: 'organisers' }), ...OUT }))
  await page.goto('/campaigns/lantern-road')
  await expect(page.getByRole('link', { name: 'More from Circle a' })).toBeVisible()
  await expect(page.locator('body')).not.toContainText('Friday')
})

for (const [what, more] of [
  ['has ended', { state: 'CONCLUDED' }],
  ['never repeats', { when: { startsAt: 1_900_000_000, endsAt: null, intervalWeeks: null } }]
] as const)
  test(`one that ${what} names no day it meets`, async ({ page }) => {
    await standIn(page, signedIn({ ...listing(more), ...OUT }))
    await page.goto('/campaigns/lantern-road')
    await expect(page.getByRole('link', { name: 'More from Circle a' })).toBeVisible()
    await expect(page.locator('body')).not.toContainText(/ (AM|PM)/)
  })

test('a campaign you run that the list doesn’t have yet still opens', async ({ page }) => {
  await standIn(
    page,
    signedIn({
      'GET /homes/lantern-road': {
        asOf: 0,
        home: { ...CAMPAIGN_HOME, canEdit: true, canName: true }
      }
    })
  )
  await page.goto('/campaigns/lantern-road/surveys')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Lantern Road')
  await expect(page.getByRole('link', { name: 'Surveys' })).toBeVisible()
})

test('a campaign that fails to open offers another try', async ({ page }) => {
  await standIn(page, signedIn({ 'GET /homes/road': failed }))
  await page.goto('/campaigns/road/surveys')
  await expect(page.getByRole('heading', { name: /couldn’t load this campaign/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('a circle that can’t be loaded isn’t called somebody else’s', async ({ page }) => {
  await standIn(page, signedIn({ 'GET /me': failed }))
  await page.goto('/circles/attic/settings')
  await expect(page.getByRole('heading', { name: /couldn’t load this circle/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('a circle that isn’t yours shows nothing you could press', async ({ page }) => {
  await standIn(page, signedIn())
  await page.goto('/circles/attic/settings')
  await expect(page.getByRole('heading', { name: 'Not a circle you run' })).toBeVisible()
  await expect(page.locator('main').getByRole('link')).toHaveCount(1)
})

test('a campaign that can’t be reached offers another try', async ({ page }) => {
  let down = true
  await standIn(
    page,
    signedIn({
      'GET /homes/lantern-road': (route: Route) =>
        down ? failed(route) : route.fulfill({ json: { asOf: 0, home: CAMPAIGN_HOME } })
    })
  )
  await page.goto('/campaigns/lantern-road')
  await expect(page.getByRole('heading', { name: /couldn’t load this campaign/ })).toBeVisible({
    timeout: 15_000
  })
  down = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'The Lantern Road' }).first()).toBeVisible()
})

const NEXT = Math.floor(Date.now() / 1000) + 86_400
const SESSION = {
  sessionId: 's1',
  title: 'The Lantern Road, session 5',
  startsAt: NEXT,
  endsAt: NEXT + 14_400,
  day: new Date(NEXT * 1000).toISOString().slice(0, 10),
  dayLabel: '',
  state: 'SCHEDULED',
  location: null,
  campaignId: 'lantern-road',
  campaignName: 'The Lantern Road',
  rosterSize: 5,
  tally: { in: 0, out: 0, maybe: 0, noReply: 5 },
  inJeopardy: false,
  mine: true,
  canAnswer: true,
  ghost: false,
  myIntent: null,
  circleId: 'a',
  role: 'player',
  quorum: {
    rule: 'unanimous',
    required: null,
    saidIn: 0,
    saidOut: 0,
    roster: 5,
    met: true,
    confirmed: false,
    state: 'SCHEDULED',
    slipped: false
  }
}
for (const [what, answer, words] of [
  [
    'never arrives',
    (route: Route) => route.abort(),
    'Kith.town didn’t answer, so that may not have saved.'
  ],
  [
    'comes after signing out',
    (route: Route) =>
      route.fulfill({
        status: 401,
        json: { error: { code: 'signed_out', message: 'Sign in first.' } }
      }),
    'You’ve been signed out.'
  ]
] as const)
  test(`an answer that ${what} says so`, async ({ page }) => {
    await standIn(page, signedIn({ 'GET /agenda': { asOf: 1, rows: [SESSION] } }))
    await page.route('**/api/v1/**', route =>
      route.request().method() === 'GET' ? route.fallback() : answer(route)
    )
    await page.goto('/agenda')
    await page.locator('main article').getByRole('button').first().click()
    await expect(page.locator('main').getByRole('alert')).toContainText(words)
  })

test('the header’s links keep to one line on a phone', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'a desktop window’s scroll bar takes room a phone’s doesn’t')
  await standIn(page, signedIn())
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/campaigns')
    const links = page.getByRole('navigation', { name: 'Main' }).getByRole('link')
    await expect(links).toHaveCount(4)
    await page.evaluate('document.fonts.ready.then(() => true)')
    const tops = await links.evaluateAll(all => all.map(a => a.getBoundingClientRect().top))
    expect(new Set(tops).size).toBe(1)
  }
})
