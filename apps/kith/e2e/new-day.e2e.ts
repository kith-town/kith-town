import { expect, test } from '@playwright/test'
import { DAY, me, NOW, plan, tables, upcoming } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** A new regular day in Settings: the sessions already made are asked about before anything is saved. */
const FIRST = Math.floor(NOW / DAY) * DAY + 2 * DAY + 19 * 3600
const made = [5, 6, 7, 8].map((number, i) => ({
  sessionId: `s${number}`,
  number,
  startsAt: FIRST + i * 7 * DAY
}))
const weekly = {
  ...plan(made.map(one => upcoming(one.number, one.startsAt))),
  cadence: { anchor: FIRST - 28 * DAY, intervalWeeks: 1, stated: true },
  regular: { made, others: [], off: [], highest: 8, byHand: [] },
  circleTimezone: 'UTC'
}
const weekdayOf = (at: number) =>
  new Date(at * 1000).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })

test.use({ timezoneId: 'UTC', locale: 'en-US' })

for (const [button, keep, sessionsMade] of [
  ['Move later sessions', false, 'move'],
  ['Move later sessions', true, 'move-after-next'],
  ['Leave later sessions', false, 'leave']
] as const) {
  test(`a new day is saved with "${sessionsMade}"`, async ({ page }) => {
    let sent: Record<string, unknown> = {}
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /me/tables': tables,
      'GET /campaigns/lantern/plan': weekly,
      'PATCH /campaigns/lantern': route => {
        sent = route.request().postDataJSON() as Record<string, unknown>
        return route.fulfill({ json: weekly })
      }
    })
    await page.goto('/campaigns/lantern/settings')
    const next = FIRST + DAY
    await page
      .getByLabel('First session', { exact: true })
      .fill(new Date(next * 1000).toISOString().slice(0, 10))
    await expect(page.locator('main')).toContainText(`Plays every ${weekdayOf(next)}, 7:00 PM to`)
    await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
    const ask = page.locator('st-dialog[open]')
    await expect(page.getByRole('dialog')).toContainText(
      `4 sessions are still on ${weekdayOf(FIRST)}s. Move them to ${weekdayOf(next)}s?`
    )
    expect(sent).toEqual({})
    if (keep) {
      await ask.getByLabel('Leave the next one where it is').check()
      await expect(ask.getByRole('listitem').first()).toContainText('Stays on')
    }
    await ask.getByRole('button', { name: button }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    expect(sent).toMatchObject({ recurrenceAnchor: next, intervalWeeks: 1, sessionsMade })
    await expect(page.locator('.settings-form > .save-row')).toHaveText('Saved.')
  })
}

test('counting the same day from elsewhere asks nothing', async ({ page }) => {
  let saved = 0
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': weekly,
    'PATCH /campaigns/lantern': route => {
      saved += 1
      return route.fulfill({ json: weekly })
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await page
    .getByLabel('First session', { exact: true })
    .fill(new Date((FIRST - 14 * DAY) * 1000).toISOString().slice(0, 10))
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  await expect.poll(() => saved).toBe(1)
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('a next session that stays put is not offered as one to leave', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': weekly
  })
  await page.goto('/campaigns/lantern/settings')
  await page
    .getByLabel('First session', { exact: true })
    .fill(new Date(FIRST * 1000).toISOString().slice(0, 10))
  await page.getByLabel('Repeats').selectOption('Every 2 weeks')
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  const ask = page.locator('st-dialog[open]')
  await expect(ask.getByRole('listitem').first()).toContainText('Session 6')
  await expect(ask.getByRole('checkbox')).toHaveCount(0)
})

test('the line under the fields is in the zone they are', async ({ page }) => {
  // Kept in a zone with its clocks moved since the first of them, so the fields are in its own.
  const zone = 'America/New_York'
  const summer = Date.UTC(2026, 6, 3, 0) / 1000
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': {
      ...weekly,
      circleTimezone: zone,
      cadence: { anchor: summer, intervalWeeks: 1, stated: true }
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await expect(page.locator('main')).toContainText(
    /Plays every Thursday, 8:00 PM to \d+:00 [AP]M, New York time\./
  )
})

test('names one that only moves when the next is left', async ({ page }) => {
  const every = made.map((one, i) => ({ ...one, startsAt: FIRST + i * 14 * DAY }))
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': {
      ...weekly,
      cadence: { anchor: FIRST - 28 * DAY, intervalWeeks: 2, stated: true },
      regular: { ...weekly.regular, made: every }
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await page
    .getByLabel('First session', { exact: true })
    .fill(new Date((FIRST + 7 * DAY) * 1000).toISOString().slice(0, 10))
  await page.getByLabel('Repeats').selectOption('Every week')
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  const ask = page.locator('st-dialog[open]')
  await expect(ask.getByRole('listitem')).toHaveCount(3)
  await ask.getByLabel('Leave the next one where it is').check()
  await expect(ask.getByRole('listitem')).toHaveCount(4)
})

test('asks about sessions made since the page was opened', async ({ page }) => {
  let plan = { ...weekly, regular: { ...weekly.regular, made: [] as typeof made } }
  let saved = 0
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': route => route.fulfill({ json: plan }),
    'PATCH /campaigns/lantern': route => {
      saved += 1
      return route.fulfill({ json: weekly })
    }
  })
  await page.goto('/campaigns/lantern/settings')
  await page
    .getByLabel('First session', { exact: true })
    .fill(new Date((FIRST + DAY) * 1000).toISOString().slice(0, 10))
  plan = weekly
  await page.locator('.settings-form').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('dialog')).toContainText('4 sessions are still on')
  expect(saved).toBe(0)
})
