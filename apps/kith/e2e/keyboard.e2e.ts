import { expect, test, type Page } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { WEEK, me, plan, row, tables } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** Getting round by keyboard, and what a screen reader is told of an answer. */

/** What has the keyboard, looking inside the kit's elements. */
const focused = (page: Page) =>
  page.evaluate<string>(
    `(() => { let at = document.activeElement; const host = at; while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement; return (host?.id || host?.textContent || '').trim() })()`
  )

test('the first Tab stop skips to the content', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: 0, rows: [] }
  })
  await page.goto('/agenda')
  await expect(page.getByRole('main')).toBeVisible()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('button', { name: 'Skip to content' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  // Past the side and the tabs, to the page itself.
  await expect(page.locator('.halves-main')).toBeFocused()
})

test('an answer keeps the keyboard’s place and is read aloud', async ({ page }) => {
  let out = false
  const evening = () =>
    row(4, WEEK, {
      myIntent: out ? 'out' : null,
      inJeopardy: out,
      role: 'player',
      quorum: { ...row(4, WEEK).quorum, rule: 'unanimous', required: null, saidOut: out ? 1 : 0 }
    })
  let answer = () => {}
  const answered = new Promise<void>(resolve => {
    answer = resolve
  })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': route => route.fulfill({ json: { asOf: 0, rows: [evening()] } }),
    [`PUT /sessions/${row(4, WEEK).sessionId}/rsvp`]: async route => {
      await answered
      out = true
      await route.fulfill({ json: { ok: true } })
    }
  })
  await page.goto('/agenda')
  const button = page.locator('.halves-main article st-button')
  await expect(button).toHaveText('I can’t make it')
  // Its own font is in before it's measured: it is another width in the fallback.
  await button.getByRole('button').focus()
  await page.evaluate('document.fonts.ready.then(() => undefined)')
  const wide = (await button.boundingBox())?.width
  await page.keyboard.press('Enter')
  await expect(button.getByRole('button')).toHaveAttribute('aria-busy', 'true')
  expect((await button.boundingBox())?.width).toBe(wide)
  expect(await focused(page)).toBe('I can’t make it')
  answer()
  await expect(button).toHaveText('I can make it')
  expect(await focused(page)).toBe('I can make it')
  await expect(page.locator('.halves-main article').getByRole('status')).toHaveText(
    'You can’t make Session 4 of The Lantern Road. It’s on hold.'
  )
})

test('a form that takes its button’s place takes the keyboard, and gives it back', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me/conduct': { yours: null }
  })
  await page.goto('/account')
  await page.getByRole('button', { name: 'Write yours' }).press('Enter')
  await expect(page.getByLabel('Your code of conduct')).toBeFocused()
  await page.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Write yours' })).toBeVisible()
  expect(await focused(page)).toBe('Write yours')
})

test('settling a poll starts on the date in front, which Enter would pick', async ({ page }) => {
  const date = (n: number, proposed: boolean) => ({
    ...{ id: `d${n}`, startsAt: WEEK + n * 86_400, endsAt: WEEK + n * 86_400 + 14_400 },
    ...{ yes: n, mine: false, proposed }
  })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: 0, rows: [] },
    'GET /me/inbox': {
      asOf: 0,
      items: [
        {
          ...{ kind: 'poll', id: 'poll:p', pollId: 'p', at: 1, circleId: 'a', roster: 4 },
          ...{ table: { id: 'lantern', name: 'The Lantern Road' }, closesAt: null, over: false },
          ...{ asks: false, answered: false, settles: true, closeOnly: false },
          session: { id: 's4', title: 'Session 4', startsAt: WEEK },
          dates: [date(1, false), date(2, true)]
        }
      ]
    }
  })
  await page.goto('/inbox')
  await page.getByRole('button', { name: 'Pick the date' }).press('Enter')
  await expect(page.getByRole('radio').nth(1)).toBeFocused()
  await expect(page.getByRole('radio').nth(1)).toBeChecked()
  await page.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(page.getByRole('button', { name: 'Pick the date' })).toBeVisible()
  expect(await focused(page)).toBe('Pick the date')
})

test('a Stop Sign that is up is an alert, and the keyboard is back on the sign', async ({
  page
}) => {
  let up = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/stop': route =>
      route.fulfill({
        json: {
          name: 'The Lantern Road',
          tellsGm: true,
          stop: up ? { at: 1, mine: true, mayLift: true, presses: ['press-01'] } : null
        }
      }),
    'POST /homes/lantern-road/stop': route => {
      up = true
      return route.fulfill({ json: { id: 'press-01', channel: true, posted: true } })
    }
  })
  await page.goto('/campaigns/lantern-road')
  await page.getByRole('button', { name: 'Stop Sign' }).press('Enter')
  await page.getByRole('button', { name: 'Yes, stop the game' }).press('Enter')
  await expect(page.getByRole('alert', { name: 'Stop Sign' })).toContainText('is paused')
  expect(await page.evaluate('document.activeElement.localName')).toBe('st-stop-sign')
})

test('each panel of a campaign is a heading, without what is said beside it', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': { ...plan([]), nextStates: ['HIATUS'] }
  })
  await page.goto('/campaigns/lantern/sessions')
  await page.getByRole('button', { name: 'Add a session' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Add a session' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: 'Break or conclude', exact: true })
  ).toBeVisible()
})

test('on a phone an answer is a finger’s size, clear of the Stop Sign', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const quorum = { ...row(4, WEEK).quorum, rule: 'quorum', required: 3, saidIn: 1, saidOut: 1 }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': {
      asOf: 0,
      rows: [row(4, WEEK, { role: 'player', quorum }), row(5, 2 * WEEK, { role: 'player' })]
    }
  })
  await page.goto('/agenda')
  await expect(page.locator('.halves-main article').first()).toContainText('1 can’t make it')
  for (const name of [/^In$/, /^Maybe$/, /^Out$/, /^I can’t make it/]) {
    const box = await page.locator('.halves-main').getByRole('button', { name }).boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
    expect(box?.width).toBeGreaterThanOrEqual(44)
    // The sign is 56px wide, 16px in from the left.
    expect(box?.x).toBeGreaterThan(72)
  }
})

test('the slideshow stands still from Pause until Play', async ({ page }) => {
  await page.clock.install()
  const game = (slug: string, name: string) => ({
    ...{ kind: 'campaign', slug, name, state: 'RUNNING', label: null, tagline: null, pitch: null },
    ...{ imageUrl: null, logoUrl: null, lead: null, soundUrl: null, players: 2, capacity: 4 },
    ...{ next: null, mine: false, open: false }
  })
  const games = [game('marsh', 'Marshlight'), game('road', 'The Lantern Road')]
  await standIn(page, {
    'GET /session': { signedIn: false },
    'GET /homes': { asOf: 0, games }
  })
  await page.goto('/slideshow')
  const showing = page.locator('.show-slide[data-current] h1')
  await expect(showing).toHaveText('Marshlight')
  await page.getByRole('button', { name: 'Pause the slideshow' }).click()
  await page.clock.runFor(20_000)
  await expect(showing).toHaveText('Marshlight')
  await page.getByRole('button', { name: 'Play the slideshow' }).click()
  await page.clock.runFor(7_500)
  await expect(showing).toHaveText('The Lantern Road')
})
