import { expect, test, type Page } from '@playwright/test'
import { SIGNED_IN, failed, standIn } from './stand-in'

/** Circles have no page of their own: their settings are behind the campaigns you run, and everybody in them on People. */
const circle = (id: string, name: string) => ({
  id,
  name,
  slug: id,
  role: 'owner',
  timezone: 'America/New_York',
  timezoneSet: true,
  connected: true
})
const table = (id: string, circleId: string, name: string, state = 'RUNNING') => ({
  id,
  circleId,
  name,
  state,
  role: 'organiser'
})
const ROAD = table('road', 'attic', 'The Lantern Road')
const TIDE = table('tide', 'attic', 'Low Tide', 'FORMING')
const MARSH = table('marsh', 'cellar', 'Marshlight')

const seat = ({ id, name }: { id: string; name: string }, more: object = {}) => ({
  id,
  name,
  role: 'player',
  ghost: false,
  signedUp: false,
  ...more
})
const person = (name: string, tables: object[], more: object = {}) => ({
  person: { id: name.toLowerCase(), name, avatarUrl: null },
  tables,
  played: 4,
  attended: 3,
  lastOut: null,
  dms: 'open',
  botDms: true,
  bot: false,
  characters: [],
  charactersAway: [],
  ...more
})
const ADA = person('Ada', [seat(ROAD, { role: 'gm' }), seat(MARSH, { role: 'gm' })])
const BRAM = person('Bram', [seat(ROAD), seat(TIDE, { signedUp: true })], { characters: ['Rook'] })
const CLEO = person('Cleo', [seat(MARSH)], { characters: ['Tamsin'] })
const DOV = person('Dov', [seat(ROAD, { ghost: true })])

const SETTINGS = {
  settings: [
    {
      key: 'horizon.sessions',
      label: 'Sessions ahead',
      kind: 'number',
      help: 'How many.',
      value: 4,
      fallback: 4,
      writable: true
    },
    {
      key: 'testing',
      label: 'Test channel',
      kind: 'text',
      help: 'Where tests post.',
      value: null,
      fallback: null,
      writable: true
    },
    {
      key: 'discord.scheduling_channel_id',
      label: 'Scheduling channel',
      kind: 'channel',
      help: 'Where it posts.',
      value: null,
      fallback: null,
      writable: true
    },
    {
      key: 'discord.admin_user_id',
      label: 'Admin',
      kind: 'person',
      help: 'Who is told.',
      value: null,
      fallback: null,
      writable: true
    },
    {
      key: 'attendance.day_of_hour',
      label: 'Reminder hour',
      kind: 'hour',
      help: 'When it reminds.',
      value: null,
      fallback: 8,
      writable: true
    }
  ]
}

const run = (page: Page, circles: object[], tables: object[], people: object[]) =>
  standIn(page, {
    'GET /session': { ...SIGNED_IN, runsTable: true, circlesRun: circles.length },
    'GET /me': { user: SIGNED_IN.user, circles },
    'GET /me/tables': { tables },
    'GET /me/inbox': { asOf: 0, items: [] },
    'GET /homes': { asOf: 0, games: [] },
    'GET /circles/attic/settings': SETTINGS,
    'GET /circles/cellar/settings': SETTINGS,
    'GET /me/people': { people }
  })

const ATTIC = circle('attic', 'The Attic')
const CELLAR = circle('cellar', 'The Cellar')
const side = (page: Page) => page.getByRole('navigation', { name: 'Which campaigns' })

test('People lists every player in every campaign, signed up ones too', async ({ page }) => {
  await run(page, [ATTIC, CELLAR], [ROAD, TIDE, MARSH], [ADA, BRAM, CLEO, DOV])
  await page.goto('/people')
  const rows = page.getByRole('region', { name: 'People' }).getByRole('listitem')
  await expect(rows).toHaveCount(3)
  await expect(rows.filter({ hasText: 'Bram' })).toContainText('Low Tide (signed up)')
  // Somebody who has only signed up has no seat to make a ghost of.
  await page.getByRole('button', { name: 'More for Bram' }).click()
  await expect(rows.filter({ hasText: 'Bram' }).getByRole('button', { name: /ghost/ })).toHaveText([
    'Make a ghostKeeps the seat. Not counted, asked or reminded.'
  ])
})

test('one circle’s settings are a link beside Campaigns, once it has a server', async ({
  page
}) => {
  await run(page, [ATTIC], [ROAD, TIDE], [ADA])
  await page.goto('/campaigns?show=run')
  await side(page).getByRole('link', { name: 'Circle', exact: true }).click()
  await expect(page).toHaveURL(/\/circles\/attic\/settings$/)
  // Its own tabs are over it, and its head has the way back.
  await expect(
    page.locator('main').getByRole('link', { name: 'Campaigns', exact: true })
  ).toBeVisible()
})

test('the one circle somebody has is never named on Campaigns, and leads to a second', async ({
  page
}) => {
  await run(page, [{ ...ATTIC, connected: false }], [ROAD], [ADA])
  await page.goto('/campaigns?show=run')
  await expect(page.getByRole('button', { name: 'Create campaign' })).toBeVisible()
  await expect(page.getByLabel('Circle', { exact: true })).toHaveCount(0)
  await expect(page.locator('main')).not.toContainText('The Attic')
  // The one way to a second.
  await side(page).getByRole('link', { name: 'Circle', exact: true }).click()
  await page.getByRole('link', { name: 'Create a circle' }).click()
  await expect(page.getByLabel('Circle name')).toBeVisible()
})

test('several circles are picked from by name', async ({ page }) => {
  await run(page, [ATTIC, CELLAR], [ROAD, MARSH], [ADA])
  await page.goto('/campaigns?show=run')
  await side(page).getByRole('link', { name: 'The Cellar' }).click()
  await expect(page).toHaveURL(/\/circles\/cellar\/settings$/)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Cellar settings')
  // A save refused in one circle isn't said in the next.
  await page.getByText('More', { exact: true }).click()
  await page.getByLabel('Sessions ahead').fill('9')
  await page.getByRole('button', { name: 'Save sessions ahead' }).click()
  await expect(page.getByLabel('Sessions ahead')).toHaveAccessibleDescription('No such route.')
  await page.getByRole('combobox', { name: 'Circle', exact: true }).selectOption('attic')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Attic settings')
  await expect(page.getByLabel('Sessions ahead')).toHaveValue('4')
  await expect(page.getByText('No such route.')).toHaveCount(0)
})

test('a circle’s setting says it is saved beside itself, under More but for the first two', async ({
  page
}) => {
  await run(page, [ATTIC], [ROAD], [ADA])
  await page.route('**/api/v1/circles/attic/settings/*', route =>
    route.fulfill({
      json: { settings: SETTINGS.settings.map((one, i) => (i ? one : { ...one, value: 6 })) }
    })
  )
  await page.goto('/circles/attic/settings')
  await expect(page.getByLabel('Scheduling channel')).toBeVisible()
  await expect(page.getByLabel('Test channel')).toBeHidden()
  await page.getByText('More', { exact: true }).click()
  await expect(page.getByLabel('Test channel')).toBeVisible()
  await page.getByLabel('Sessions ahead').fill('6')
  await page.getByRole('button', { name: 'Save sessions ahead' }).click()
  await expect(page.getByLabel('Sessions ahead')).toHaveAccessibleDescription('Saved.')
})

test('a circle’s admin says when it isn’t set, and its hour is a list of times', async ({
  page
}) => {
  await run(page, [ATTIC], [ROAD], [ADA])
  let sent: unknown
  await page.route('**/api/v1/circles/attic/settings/*', route => {
    sent = route.request().postDataJSON()
    return route.fulfill({ json: SETTINGS })
  })
  await page.goto('/circles/attic/settings')
  await page.getByText('More', { exact: true }).click()
  await expect(page.getByLabel('Admin')).toHaveAttribute(
    'placeholder',
    'Not set. Start typing a name'
  )
  const hour = page.getByLabel('Reminder hour')
  await expect(hour.locator('option:checked')).toHaveText('8:00 AM, the default')
  await hour.selectOption('18')
  await page.getByRole('button', { name: 'Save reminder hour' }).click()
  await expect.poll(() => sent).toEqual({ value: 18 })
})

for (const [from, to] of [
  ['/circles', /\/campaigns\?show=run$/],
  ['/circles?new', /\/campaigns\?show=run&new=true$/],
  ['/circles/attic', /\/circles\/attic\/settings$/],
  // Until a campaign named its own game, a circle kept a list of them.
  ['/circles/attic/games', /\/circles\/attic\/settings$/]
] as const)
  test(`${from} still opens`, async ({ page }) => {
    await run(page, [ATTIC], [ROAD], [ADA])
    await page.goto(from)
    await expect(page).toHaveURL(to)
    await expect(page.getByLabel('Circle name')).toHaveCount(from.endsWith('new') ? 1 : 0)
  })

test('a server link that ran out is said on Campaigns', async ({ page }) => {
  await run(page, [ATTIC], [ROAD], [ADA])
  await page.goto('/circles?connect=expired')
  await expect(page.getByRole('alert')).toContainText('That server link expired')
})

test('starting a circle leads straight to its first campaign', async ({ page }) => {
  await run(page, [], [], [])
  await page.route('**/api/v1/circles', route => route.fulfill({ status: 201, json: CELLAR }))
  // Read once; the read after it is made fails.
  let reads = 0
  await page.route('**/api/v1/me', route =>
    reads++ ? failed(route) : route.fulfill({ json: { user: SIGNED_IN.user, circles: [ATTIC] } })
  )
  await page.route('**/api/v1/session', route =>
    route.fulfill({ json: { ...SIGNED_IN, runsTable: false, circlesRun: 0 } })
  )
  await page.goto('/campaigns?show=run&new')
  await page.getByLabel('Circle name').fill('The Cellar')
  await page.getByRole('button', { name: 'Create circle' }).click()
  await expect(page).toHaveURL(/\/campaigns\?show=run&circle=cellar$/)
  await expect(page.getByText('Create a campaign').first()).toBeVisible()
  await expect(page.getByLabel('Circle', { exact: true })).toHaveValue('cellar')
  await expect(page.getByLabel('Circle name')).toHaveCount(0)
})

test('somebody who runs nothing yet is offered a campaign to run', async ({ page }) => {
  await run(page, [], [], [])
  await page.route('**/api/v1/session', route =>
    route.fulfill({ json: { ...SIGNED_IN, runsTable: false, circlesRun: 0 } })
  )
  await page.goto('/campaigns')
  // Only somebody who runs one has people in it.
  await expect(side(page).getByRole('link', { name: 'People' })).toHaveCount(0)
  await page.locator('main').getByRole('link', { name: 'Run a campaign' }).click()
  // The campaign itself, with no circle to make first.
  await expect(page.getByLabel('Circle name')).toHaveCount(0)
  let made: unknown
  await page.route('**/api/v1/campaigns', route => {
    made = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { id: 'road' } })
  })
  await page.getByLabel('Name', { exact: true }).fill('The Lantern Road')
  await page.getByLabel('Also create on').selectOption('duality-town')
  await expect(page.getByLabel('Game system')).toHaveValue('Daggerheart')
  // Emptied, it stays so.
  await page.getByLabel('Game system').fill('')
  await expect(page.getByLabel('Game system')).toHaveValue('')
  await page.getByLabel('Game system').fill('Lanternfall')
  await page.getByLabel('Also create on').selectOption('')
  await expect(page.getByLabel('Game system')).toHaveValue('Lanternfall')
  await page.getByRole('button', { name: 'Create campaign' }).click()
  await expect(page).toHaveURL(/\/campaigns\/road$/)
  expect(made).toEqual({ name: 'The Lantern Road', system: 'Lanternfall' })
})
