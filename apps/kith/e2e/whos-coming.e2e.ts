import { expect, type Route, test } from '@playwright/test'
import { failed, SIGNED_IN, standIn } from './stand-in'

/** Who is coming, and what is asked of you, in the words of each campaign's own rule. */
const NEXT = Math.floor(Date.now() / 1000) + 3 * 86_400
const me = {
  user: SIGNED_IN.user,
  circles: [{ id: 'a', name: 'The Attic', slug: 'a', role: 'member', timezone: 'Europe/London' }]
}

const row = (
  id: string,
  campaignName: string,
  over: Record<string, unknown> & { quorum?: object } = {}
) => ({
  sessionId: id,
  title: `${campaignName}, session 5`,
  startsAt: NEXT,
  endsAt: NEXT + 14_400,
  day: new Date(NEXT * 1000).toISOString().slice(0, 10),
  dayLabel: '',
  state: 'SCHEDULED',
  location: null,
  campaignId: id,
  campaignName,
  rosterSize: 5,
  tally: { in: 0, out: 0, maybe: 0, noReply: 5 },
  inJeopardy: false,
  mine: true,
  canAnswer: true,
  ghost: false,
  myIntent: null,
  circleId: 'a',
  role: 'player',
  ...over,
  quorum: {
    rule: 'unanimous',
    required: null,
    saidIn: 0,
    saidOut: 0,
    roster: 5,
    met: true,
    confirmed: false,
    state: 'SCHEDULED',
    slipped: false,
    ...over.quorum
  }
})
const lantern = row('lantern', 'The Lantern Road')
const ember = row('ember', 'The Ember Court', {
  quorum: { rule: 'quorum', required: 3, saidIn: 1, met: false }
})
const agenda = (rows: object[]) => ({ asOf: NEXT - 3 * 86_400, rows })

test('the agenda asks only where a yes is needed', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': agenda([lantern, ember])
  })
  await page.goto('/agenda')
  const rows = page.locator('.halves-main article.session-row')
  // Nobody is out, so it says nothing: the squares count them.
  await expect(rows.nth(0).locator('.session-out')).toBeEmpty()
  await expect(
    rows.nth(0).getByRole('img', { name: '5 in, 0 maybe, 0 out, 0 no reply' })
  ).toBeVisible()
  await expect(rows.nth(0).getByRole('button')).toHaveCount(1)
  await expect(rows.nth(0).getByRole('button', { name: 'I can’t make it' })).toBeVisible()
  await expect(rows.nth(1)).toContainText('Needs 2 more')
  await expect(rows.nth(1).getByRole('button')).toHaveCount(3)
  await expect(rows.nth(1).getByRole('button', { name: 'Maybe' })).toBeVisible()
  await expect(
    page.getByText('In The Lantern Road you’re down as coming unless you say you can’t.')
  ).toBeVisible()
})

test('with every campaign counting silence as coming, nothing needs an answer', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': agenda([row('lantern', 'The Lantern Road', { quorum: { saidOut: 1 } })]),
    'GET /me/inbox': { items: [] }
  })
  await page.goto('/agenda')
  await expect(page.getByText('You’re down as coming unless you say you can’t.')).toBeVisible()
  await expect(page.locator('.halves-main article.session-row')).toContainText('1 can’t make it')
  await expect(page.getByText('Needs your answer')).toHaveCount(0)
  await page.goto('/inbox')
  await expect(page.getByText('Nothing’s waiting on you.')).toBeVisible()
})

test('an empty inbox says when an answer is still needed', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': agenda([ember]),
    'GET /me/inbox': { items: [] }
  })
  await page.goto('/inbox')
  await expect(page.getByText('Nothing in your Inbox.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'See what needs your answer' })).toBeVisible()
})

test('a ghost is told they aren’t down to play, with nothing to press', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': agenda([row('lantern', 'The Lantern Road', { canAnswer: false, ghost: true })])
  })
  await page.goto('/agenda')
  const only = page.locator('.halves-main article.session-row')
  await expect(only).toContainText('You’re not down to play at the moment.')
  await expect(only.getByRole('button')).toHaveCount(0)
})

const invite = (over: object = {}) => ({
  campaign: { id: 'lantern', name: 'The Lantern Road' },
  gm: 'Morgan',
  game: 'Lamplighters',
  when: { startsAt: NEXT, intervalWeeks: 1 },
  seatsLeft: 1,
  joining: 'seat',
  mine: null,
  ...over
})

for (const [name, over, says, button] of [
  ['a seat', {}, /^Lamplighters\. Every \w+day, .+\. 1 seat left\.$/, 'Join as a player'],
  [
    'a waitlist',
    { seatsLeft: 0, joining: 'waitlist' },
    /joining puts you on its waitlist/,
    'Join the waitlist'
  ],
  ['no seat', { seatsLeft: 0, joining: 'full' }, /^This campaign is full\./, null],
  ['your own place', { mine: 'in' }, /^You’re already in this one\.$/, null]
] as const) {
  test(`an invite says what it opens onto: ${name}`, async ({ page }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /invites/abcdefghijklmnop': invite(over)
    })
    await page.goto('/invite/abcdefghijklmnop')
    await expect(page.locator('main p').filter({ hasText: says })).toBeVisible()
    const buttons = page.locator('main').getByRole('button')
    await expect(buttons).toHaveCount(button ? 1 : 0)
    if (button) await expect(buttons).toHaveAccessibleName(button)
  })
}

test('joining asks how to hear about sessions, with no answer picked for them', async ({
  page
}) => {
  let on = false
  let answered = false
  const choice = () => ({ emailReminders: on, address: 'ada@example.com', answered })
  await standIn(page, {
    'GET /session': { ...SIGNED_IN, discord: false },
    'GET /me': me,
    'GET /invites/abcdefghijklmnop': invite(),
    'POST /invites/abcdefghijklmnop': { outcome: 'seated', campaignId: 'lantern' },
    'GET /me/email-reminders': route => route.fulfill({ json: choice() }),
    'PUT /me/email-reminders': route => {
      answered = true
      on = route.request().postDataJSON().emailReminders
      return route.fulfill({ json: choice() })
    }
  })
  await page.goto('/invite/abcdefghijklmnop')
  await page.getByRole('button', { name: 'Join as a player' }).click()
  await expect(
    page.getByRole('heading', { name: 'How do you want to hear about sessions?' })
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Keep it on Kith.town' })).toBeVisible()
  // Nothing to DM without Discord.
  await expect(page.getByRole('button', { name: 'DM me on Discord' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Email me' }).click()
  const said = page.getByRole('status').filter({ hasText: 'Emails go to ada@example.com.' })
  await expect(said).toBeFocused()
  expect(on).toBe(true)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Email me' })).toHaveCount(0)
})

test('the bot’s DMs are a third answer, for somebody with Discord', async ({ page }) => {
  let dms: unknown
  await standIn(page, {
    'GET /session': { ...SIGNED_IN, discord: true },
    'GET /me': me,
    'GET /invites/abcdefghijklmnop': invite(),
    'POST /invites/abcdefghijklmnop': { outcome: 'seated', campaignId: 'lantern' },
    // Discord alone gives no address, so email isn't offered.
    'GET /me/email-reminders': route =>
      route.fulfill({
        json: { emailReminders: false, address: null, answered: dms !== undefined }
      }),
    'PUT /me/dms': route => {
      dms = route.request().postDataJSON()
      return route.fulfill({ json: dms as object })
    }
  })
  await page.goto('/invite/abcdefghijklmnop')
  await page.getByRole('button', { name: 'Join as a player' }).click()
  await expect(page.getByRole('button', { name: 'Keep it on Kith.town' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Email me' })).toHaveCount(0)
  await page.getByRole('button', { name: 'DM me on Discord' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'The bot DMs you' })).toBeFocused()
  expect(dms).toEqual({ botDms: true, always: true })
})

test('Party holds still where there is no server to search and no invite link', async ({
  page
}) => {
  let asked = 0
  const refuse = (status: number, code: string) => (route: Route) => {
    asked += 1
    return route.fulfill({ status, json: { error: { code, message: 'No.' } } })
  }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': {
      tables: [{ id: 'lantern', circleId: 'a', name: 'Lantern', state: 'RUNNING', role: 'gm' }]
    },
    'GET /campaigns/lantern/members': {
      asks: 'person-1',
      signups: [],
      joining: [],
      full: false,
      acceptingSignups: true,
      members: [
        { person: SIGNED_IN.user, role: 'gm', characterName: null, ghost: false, bot: false }
      ]
    },
    'GET /campaigns/lantern/invite': refuse(409, 'conflict'),
    'GET /circles/a/server': refuse(404, 'not_found')
  })
  await page.goto('/games/lantern/party')
  await page.getByRole('button', { name: 'More for Ada' }).click()
  await page.getByRole('button', { name: 'Add character' }).click()
  const box = page.getByLabel('Ada’s character', { exact: true })
  await box.fill('Wren')
  await page.waitForTimeout(500)
  await expect(box).toHaveValue('Wren')
  // Closed, the keyboard is back on what opened it.
  await box.press('Escape')
  await expect(page.getByRole('button', { name: 'More for Ada' })).toBeFocused()
  // Once each, and once more as the panels mount: never round and round.
  expect(asked).toBeLessThan(6)
})

test('a full campaign still lets somebody signed out sign in to it', async ({ page }) => {
  await standIn(page, {
    'GET /session': { signedIn: false },
    'GET /invites/abcdefghijklmnop': invite({ seatsLeft: 0, joining: 'full' })
  })
  await page.goto('/invite/abcdefghijklmnop')
  await expect(page.locator('main').getByRole('link', { name: 'Sign in' })).toBeVisible()
})

test('an empty inbox promises nothing when the agenda can’t be read', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/inbox': { items: [] },
    'GET /agenda': failed
  })
  await page.goto('/inbox')
  await expect(page.getByText('Nothing in your Inbox.')).toBeVisible()
  await expect(page.getByText('Nothing’s waiting on you.')).toHaveCount(0)
})

test('a forming campaign’s own GM isn’t asked to sign up for a seat', async ({ page }) => {
  const home = (gm: string) => ({
    kind: 'campaign',
    slug: 'lantern',
    listing: {
      kind: 'campaign',
      id: 'lantern',
      name: 'The Lantern Road',
      state: 'FORMING',
      visibility: 'public',
      open: true,
      capacity: 4,
      taken: 0,
      waitlist: 0,
      interested: 0,
      when: { startsAt: null, endsAt: null, intervalWeeks: null },
      mine: null,
      held: false,
      circle: { id: 'a', name: 'The Attic', slug: 'attic' }
    },
    member: true,
    canEdit: false,
    roster: [
      {
        person: { id: gm, name: 'A GM', avatarUrl: null },
        character: null,
        sheetUrl: null,
        mine: false,
        role: 'gm',
        state: 'in'
      }
    ],
    upcoming: [],
    past: [],
    canName: gm === 'person-1',
    calendarUrl: null,
    links: [],
    pages: []
  })
  const play = page.getByRole('button', { name: 'Ask to join' })
  for (const [gm, buttons] of [
    ['person-1', 0],
    ['person-2', 1]
  ] as const) {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /homes/lantern': { asOf: 0, home: home(gm) }
    })
    await page.goto('/games/lantern')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('The Lantern Road')
    await expect(play).toHaveCount(buttons)
    // Theirs is the way to run it.
    await expect(page.getByRole('link', { name: 'Settings' })).toHaveCount(1 - buttons)
  }
})
