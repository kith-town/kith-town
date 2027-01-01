import { expect, type Page, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { me, plan, row, session, WEEK } from './lantern'
import { SIGNED_IN, failed, standIn } from './stand-in'

/** Each campaign has one page, with tabs, and every address a part of it had before leads to that part. */
const NAME = CAMPAIGN_HOME.listing.name
const as = (gm: boolean) => ({
  'GET /session': SIGNED_IN,
  'GET /me': me,
  'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canEdit: gm, canName: gm } },
  'GET /campaigns/lantern-road/plan': { ...plan([]), id: 'lantern-road', name: NAME }
})
const tabs = (page: Page) =>
  page.getByRole('navigation', { name: 'Campaign', exact: true }).getByRole('link')
const HERE = '/campaigns/lantern-road'

for (const [before, now] of [
  ['', ''],
  ['/roster', '/party'],
  ['/record', '/sessions#past'],
  ['/surveys', '/surveys'],
  ['/page', '/settings/page'],
  ['/campaign', '/settings'],
  ['/reminders', '/settings/reminders'],
  ['/sessions/s1', '/sessions/s1']
] as const)
  test(`/tables/<campaign>${before} opens ${now || 'Overview'}`, async ({ page }) => {
    await standIn(page, as(true))
    await page.goto(`/tables/lantern-road${before}`)
    await expect(page).toHaveURL(new RegExp(`${HERE}${now}$`))
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME)
  })

test('the list of those you run moved to Campaigns', async ({ page }) => {
  await standIn(page, {
    ...as(true),
    'GET /session': { ...SIGNED_IN, runsTable: true },
    'GET /homes': { asOf: 0, games: [] }
  })
  for (const path of ['/tables', '/circles']) {
    await page.goto(path)
    await expect(page).toHaveURL(/\/campaigns\?show=run$/)
  }
})

test('for a player, who runs none, the old list of campaigns is theirs', async ({ page }) => {
  await standIn(page, { ...as(false), 'GET /homes': { asOf: 0, games: [] } })
  await page.goto('/tables')
  await expect(page).toHaveURL(/\/campaigns\?show=yours$/)
})

test('one linked to a game site opens there from the top of every tab', async ({ page }) => {
  const link = {
    id: 'l1',
    label: 'The Lantern Road',
    url: 'https://duality.town/campaigns/abc/',
    kind: 'other',
    visibility: 'members',
    position: 0
  }
  const answers = as(false)
  await standIn(page, {
    ...answers,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, links: [link] } }
  })
  for (const tab of ['', '/party', '/sessions']) {
    await page.goto(`${HERE}${tab}`)
    await expect(page.getByRole('link', { name: 'Open on Duality.town' })).toHaveAttribute(
      'href',
      'https://duality.town/auth/hand-off/?from=kith&to=%2Fcampaigns%2Fabc%2F'
    )
  }
})

test('its GM has seven tabs, each with its own title', async ({ page }) => {
  await standIn(page, as(true))
  await page.goto(HERE)
  await expect(tabs(page)).toHaveText([
    'Overview',
    'Party',
    'Sessions',
    'Wiki',
    'Safety',
    'Surveys',
    'Settings'
  ])
  await expect(page).toHaveTitle(`${NAME} · Kith.town`)
  for (const name of ['Party', 'Sessions', 'Wiki', 'Safety', 'Surveys', 'Settings']) {
    await tabs(page).filter({ hasText: name }).click()
    await expect(page).toHaveURL(`${HERE}/${name.toLowerCase()}`)
    await expect(page).toHaveTitle(`${name}, ${NAME} · Kith.town`)
    await expect(tabs(page).filter({ hasText: name })).toHaveAttribute('aria-current', 'page')
  }
})

test('a player has five, and a GM’s address opens the first', async ({ page }) => {
  await standIn(page, as(false))
  await page.goto(`${HERE}/settings`)
  await expect(page).toHaveURL(HERE)
  await expect(tabs(page)).toHaveText(['Overview', 'Party', 'Sessions', 'Wiki', 'Safety'])
})

test('the header has four links, the same on every page', async ({ page }) => {
  await standIn(page, as(true))
  const main = page.getByRole('navigation', { name: 'Main' }).getByRole('link')
  for (const path of ['/inbox', HERE, `${HERE}/settings`]) {
    await page.goto(path)
    await expect(main).toHaveText([/^Home/, /^Agenda/, /^Campaigns/, /^Inbox/])
  }
})

test('a player sent their GM’s stranger’s view gets the page itself, menu and all', async ({
  page
}) => {
  await standIn(page, as(false))
  await page.goto(`${HERE}?as=stranger`)
  await expect(page).toHaveURL(HERE)
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(tabs(page)).toHaveCount(5)
})

test('a GM whose list is behind still opens a campaign only they may see', async ({ page }) => {
  const { 'GET /homes/lantern-road': _, ...rest } = as(true)
  await standIn(page, { ...rest, 'GET /me/tables': { tables: [] } })
  await page.goto(HERE)
  await expect(page).toHaveURL(`${HERE}/sessions`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(NAME)
  // Not known to be gone, it says it didn't load.
  await standIn(page, {
    ...rest,
    'GET /me/tables': { tables: [] },
    'GET /campaigns/lantern-road/plan': failed
  })
  await page.reload()
  await expect(page.getByRole('heading', { name: /couldn’t load this campaign/ })).toBeVisible()
  const again = page.getByRole('button', { name: /^Try again/ })
  await again.click()
  await expect(page.getByRole('link', { name: /@kith\.town/ })).toBeVisible()
  await expect(again).toBeFocused()
})

test('a GM answers for a later session on its own page', async ({ page }) => {
  const quorum = { ...row(5, WEEK).quorum, rule: 'count', required: 3, met: false }
  const later = row(5, WEEK, { quorum, campaignId: 'lantern-road', role: 'gm' })
  let sent: unknown
  await standIn(page, {
    ...as(true),
    'GET /homes/lantern-road': {
      asOf: 0,
      home: { ...CAMPAIGN_HOME, canEdit: true, canName: true, upcoming: [later] }
    },
    'GET /sessions/s5/plan': session(5, WEEK, { quorum, campaignId: 'lantern-road' }),
    'PUT /sessions/s5/rsvp': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: {} })
    }
  })
  await page.goto(`${HERE}/sessions/s5`)
  await page.locator('main').getByRole('button', { name: /^In\b/ }).click()
  await expect.poll(() => sent).toMatchObject({ intent: 'in' })
})
