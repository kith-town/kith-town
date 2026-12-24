import { expect, test, type Route } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home.ts'
import { SIGNED_IN, standIn } from './stand-in.ts'

/** Asking to join a campaign, answering who asks, and the switch for whether anybody may. */
const me = { ...SIGNED_IN.user, organiser: false }
const person = (id: string, name: string) => ({ id, name, avatarUrl: null })

const home = (over: object = {}, roster: object[] = []) => ({
  asOf: 0,
  home: {
    ...CAMPAIGN_HOME,
    member: false,
    roster: [{ person: person('gm-1', 'Rowan'), role: 'gm', character: null }, ...roster],
    listing: {
      ...CAMPAIGN_HOME.listing,
      state: 'FORMING',
      open: true,
      taken: 1,
      mine: null,
      ...over
    }
  }
})

for (const [name, over, says, buttons] of [
  ['nobody yet', {}, /asks for a seat/, ['I Want To Play', 'Interested']],
  ['asked', { mine: 'asked' }, /you’re told when they do/, ['Never mind']],
  ['said not this time', { mine: 'declined' }, /invite link from them still works/, []],
  ['interested', { mine: 'interested' }, /don’t have a seat/, ['I Want To Play', 'Un-sign up']],
  ['on the waitlist', { mine: 'waitlisted' }, /told when one opens up/, ['Un-sign up']],
  ['running', { state: 'RUNNING' }, /Whoever runs it answers/, ['I Want To Play']]
] as const) {
  test(`a campaign’s page says where you stand: ${name}`, async ({ page }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /homes/lantern-road': home(over)
    })
    await page.goto('/games/lantern-road')
    const wayIn = page.locator('.halves-actions')
    await expect(wayIn.getByText(says)).toBeVisible()
    await expect(wayIn.getByRole('button')).toHaveCount(buttons.length)
    for (const name of buttons) {
      await expect(wayIn.getByRole('button', { name, exact: true })).toBeVisible()
    }
  })
}

test('a campaign not accepting sign-ups has no way in on its page', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': home({ open: false })
  })
  await page.goto('/games/lantern-road')
  await expect(page.getByRole('heading', { name: 'Signed up so far' })).toBeVisible()
  await expect(page.locator('.halves-actions')).toHaveCount(0)
})

test('somebody in a running campaign is shown the invite to its Discord server', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': home(
      { state: 'RUNNING', mine: 'in', invite: 'https://discord.gg/inv1' },
      [{ person: SIGNED_IN.user, role: 'player', character: null, mine: true }]
    )
  })
  await page.goto('/games/lantern-road')
  const join = page.getByRole('link', { name: 'Join the game’s Discord server' })
  await expect(join).toHaveAttribute('href', 'https://discord.gg/inv1')
  // A seat in a running one is given up below its roster, never beside the invite.
  await expect(page.getByRole('button', { name: 'Un-sign up' })).toHaveCount(0)
})

const party = (over: object = {}) => ({
  asks: 'person-1',
  members: [{ person: SIGNED_IN.user, role: 'gm', characterName: null, ghost: false, bot: false }],
  signups: [
    { person: person('p-2', 'Wren'), characterName: null, state: 'in' },
    { person: person('p-3', 'Eli'), characterName: null, state: 'interested' }
  ],
  joining: [{ id: 'ask-1', person: person('p-4', 'Dov'), askedAt: 1_780_000_000 }],
  full: false,
  acceptingSignups: true,
  ...over
})

const partyPage = (over: object = {}) => ({
  'GET /session': SIGNED_IN,
  'GET /me': me,
  'GET /me/tables': {
    tables: [{ id: 'lantern', circleId: 'a', name: 'Lantern', state: 'FORMING', role: 'gm' }]
  },
  'GET /campaigns/lantern/members': party(over),
  'GET /campaigns/lantern/invite': { code: 'abc', url: 'https://kith.town/invite/abc' },
  'GET /circles/a/server': { connected: false, channels: [], roles: [] },
  'GET /listings/campaign/lantern': {
    asOf: 0,
    listing: { ...CAMPAIGN_HOME.listing, id: 'lantern', visibility: 'members', state: 'FORMING' }
  }
})

test('Party lists who asks to join, and a no is asked once first', async ({ page }) => {
  await standIn(page, {
    ...partyPage(),
    'PUT /asks/ask-1': { outcome: 'declined', place: null, message: 'You said not this time.' }
  })
  await page.goto('/games/lantern/party')
  const asking = page.locator('section', {
    has: page.getByRole('heading', { name: 'Asking to join' })
  })
  await expect(asking).toContainText('Dov')
  await expect(page.getByRole('heading', { name: 'Interested' })).toBeVisible()
  await asking.getByRole('button', { name: 'Not this time' }).click()
  const sure = page.locator('st-confirm[open]')
  await expect(page.getByText('can’t ask to join this campaign again')).toBeVisible()
  const put = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/asks/ask-1'))
  await sure.getByRole('button', { name: 'Not this time' }).click()
  expect((await put).postDataJSON()).toEqual({ answer: 'decline' })
  await expect(asking.getByRole('status')).toHaveText('You said not this time.')
})

test('one switch says whether the campaign accepts sign-ups', async ({ page }) => {
  await standIn(page, {
    ...partyPage({ joining: [] }),
    'PATCH /campaigns/lantern': { acceptingSignups: false }
  })
  await page.goto('/games/lantern/party')
  const toggle = page.getByRole('switch')
  await expect(toggle).toHaveAccessibleName('Accepting sign-ups')
  await expect(toggle).toBeChecked()
  // Private, so the switch alone lets nobody in: it says where that is changed.
  await expect(page.getByText('Only people with your invite link can join.')).toBeVisible()
  await toggle.click()
  await expect(toggle).toHaveAccessibleName('Not accepting sign-ups')
  await expect(toggle).not.toBeChecked()
  await expect(page.getByText('Your invite link still works.')).toBeVisible()
})

test('somebody signed up can be taken out before it starts', async ({ page }) => {
  let gone = false
  await standIn(page, {
    ...partyPage({ joining: [] }),
    'DELETE /campaigns/lantern/members/p-2': (route: Route) => {
      gone = true
      return route.fulfill({ json: party({ joining: [], signups: [] }) })
    }
  })
  await page.goto('/games/lantern/party')
  const off = page.getByRole('button', { name: 'Take out Wren' })
  // Somebody only interested holds no place to be taken out of.
  await expect(page.getByRole('button', { name: 'Take out Eli' })).toHaveCount(0)
  await off.click()
  expect(gone).toBe(false)
  await page.locator('st-confirm[open]').getByRole('button', { name: 'Take them out' }).click()
  await expect(off).toHaveCount(0)
  expect(gone).toBe(true)
  await expect(page.getByText('Wren is out of the campaign.')).toBeVisible()
})

test('making somebody a ghost is said beside the party, and undone there', async ({ page }) => {
  const seated = (ghost: boolean) =>
    party({
      joining: [],
      members: ['Ada', 'Bram'].map(name => ({
        person: person(name.toLowerCase(), name),
        role: 'player',
        characterName: null,
        ghost: ghost && name === 'Ada',
        bot: false
      }))
    })
  const sent: unknown[] = []
  await standIn(page, {
    ...partyPage({}),
    'GET /campaigns/lantern/members': seated(false),
    'PUT /campaigns/lantern/members/ada': (route: Route) => {
      const body = route.request().postDataJSON() as { ghost: boolean }
      sent.push(body)
      return route.fulfill({ json: seated(body.ghost) })
    }
  })
  await page.goto('/games/lantern/party')
  await page.getByRole('button', { name: 'More for Ada' }).click()
  await page.getByRole('button', { name: /^Make a ghost/ }).click()
  await expect(page.getByText('Ada is a ghost now. They keep their seat.')).toBeVisible()
  // The row went: the keyboard is on the one that took its place.
  await expect(page.getByRole('button', { name: 'Add character: Bram' })).toBeFocused()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByText('Ada is back in the party.')).toBeVisible()
  expect(sent).toEqual([{ ghost: true }, { ghost: false }])
})
