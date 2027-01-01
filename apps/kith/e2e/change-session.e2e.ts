import { expect, test, type Page } from '@playwright/test'
import { DAY, me, plan, session, tables, upcoming, WEEK } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** Another time or place for a session, two at once, and a campaign's usual place. */
const dayOf = (page: Page, unix: number) =>
  page.evaluate(at => {
    const d = new Date(at * 1000)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }, unix)

test('a session moves to another day, and says what becomes of who was out', async ({ page }) => {
  let sent: { startsAt: number; place?: object } | undefined
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': session(4, WEEK, {
      roster: [{ ...session(4, WEEK).roster[0], intent: 'out' }]
    }),
    'POST /sessions/s4/change': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { outcome: 'changed' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Change time or place' }).click()
  const form = page.getByRole('form', { name: 'Change time or place' })
  const send = form.getByRole('button', { name: 'Change session and tell the party' })
  // Nothing to send yet, and it says so.
  await send.click()
  await expect(form).toContainText('Nothing to change yet. Pick another time or place.')
  await form.getByLabel('Day', { exact: true }).fill(await dayOf(page, WEEK + DAY))
  await expect(form).toContainText(
    'Cleo can’t make the old time. At the new one, they count as coming unless they say they can’t.'
  )
  await form.getByLabel('Place', { exact: true }).fill('The Attic')
  await send.click()
  const said = page.getByRole('status').filter({ hasText: 'Session 4 is now' })
  await expect(said).toContainText('at its new place. The party will be told in Discord.')
  await expect(said).toBeFocused()
  await expect(form).toHaveCount(0)
  expect(sent?.place).toEqual({ location: 'The Attic' })
  expect(Math.abs((sent?.startsAt ?? 0) - WEEK - DAY)).toBeLessThan(60)
})

test('locked in, only its closing time and place change', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /sessions/s4/plan': session(4, WEEK, { state: 'LOCKED' })
  })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Change time or place' }).click()
  const form = page.getByRole('form', { name: 'Change time or place' })
  await expect(form.getByLabel('Day', { exact: true })).toBeDisabled()
  await expect(form.getByLabel(/^Starts/)).toBeDisabled()
  await expect(form.getByLabel(/^Ends/)).toBeEnabled()
})

test('one with a place of its own can go back to its campaign’s channel', async ({ page }) => {
  let sent: { place?: object } | undefined
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': {
      ...plan([upcoming(4, WEEK)]),
      locationType: 'voice',
      discordVoiceChannelId: '900'
    },
    'GET /campaigns/lantern/places': { channels: [], suggested: null },
    'GET /sessions/s4/plan': session(4, WEEK, { location: 'Cleo’s house', placeSaid: true }),
    'POST /sessions/s4/change': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { outcome: 'changed' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Change time or place' }).click()
  const form = page.getByRole('form', { name: 'Change time or place' })
  await expect(form.getByLabel('Place', { exact: true })).toHaveValue('Cleo’s house')
  await form.getByLabel('Where').selectOption({ label: 'Usual channel' })
  await form.getByRole('button', { name: 'Change session and tell the party' }).click()
  await expect(form).toHaveCount(0)
  expect(sent?.place).toEqual({})
})

test('one at the same time as another asks first, moved or added', async ({ page }) => {
  let changes = 0
  let added = 0
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK), upcoming(5, WEEK + DAY + 7200)]),
    'GET /sessions/s4/plan': session(4, WEEK),
    'POST /sessions/s4/change': route => {
      changes++
      return route.fulfill({ json: { outcome: 'changed' } })
    },
    'POST /campaigns/lantern/sessions': route => {
      added++
      return route.fulfill({ status: 201, json: { id: 's6' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions')
  // The list says when each one is.
  await expect(page.locator('.session-row').filter({ hasText: 'Session 5' })).toContainText(
    /\d:\d\d (AM|PM)/
  )
  await page.getByRole('button', { name: 'Change time or place' }).click()
  const form = page.getByRole('form', { name: 'Change time or place' })
  await form.getByLabel('Day', { exact: true }).fill(await dayOf(page, WEEK + DAY))
  await form.getByRole('button', { name: 'Change session and tell the party' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('Session 5 is on at the same time')
  await ask.getByRole('button', { name: 'Cancel' }).click()
  expect(changes).toBe(0)
  await form.getByRole('button', { name: 'Change session and tell the party' }).click()
  await ask.getByRole('button', { name: 'Change session' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Session 4 is now' })).toBeVisible()
  expect(changes).toBe(1)

  await page.getByRole('button', { name: 'Add a session' }).click()
  const panel = page.locator('#add-session')
  const starts = await page.evaluate(at => {
    const d = new Date(at * 1000)
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }, WEEK)
  await panel.getByLabel('Day', { exact: true }).fill(await dayOf(page, WEEK + DAY))
  await panel.getByLabel(/^Starts/).fill(starts)
  await panel.getByRole('button', { name: 'Add session' }).click()
  await expect(ask).toContainText('Add this as well?')
  await ask.getByRole('button', { name: 'Add session' }).click()
  await expect(page.locator('.add-row').getByRole('status')).toContainText('Added for')
  expect(added).toBe(1)
})

test('a campaign says where it usually meets', async ({ page }) => {
  let sent: object | undefined
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([]),
    'PATCH /campaigns/lantern': route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { ...plan([]), usualPlace: 'The Attic' } })
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await page.getByLabel('Usual place').fill('The Attic')
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Saved.')).toBeVisible()
  expect(sent).toEqual({ usualPlace: 'The Attic' })
})
