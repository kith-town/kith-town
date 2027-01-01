import { expect, test } from '@playwright/test'
import { me, plan, session, tables, upcoming, WEEK } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** A button that sends something new is never gray: pressed too soon, it says what is missing. */
const asGm = {
  'GET /session': SIGNED_IN,
  'GET /me': me,
  'GET /me/tables': tables,
  'GET /campaigns/lantern/plan': {
    ...plan([upcoming(4, WEEK)]),
    cadence: { ...plan([]).cadence, stated: 'Every week' }
  }
}

test('adding a session with nothing filled in marks each field, and the first one is ready to type in', async ({
  page
}) => {
  let sent = 0
  await standIn(page, {
    ...asGm,
    'POST /campaigns/lantern/sessions': route => {
      sent += 1
      return route.fulfill({ json: { id: 's9' } })
    }
  })
  await page.goto('/campaigns/lantern/sessions')
  await page.getByRole('button', { name: 'Add a session' }).click()
  const form = page.locator('#add-session')
  const name = form.getByLabel('Name', { exact: true })
  await expect(form.locator('.missing')).toHaveCount(0)
  await form.getByRole('button', { name: 'Add session' }).click()
  await expect(form.locator('.missing')).toHaveText([
    'Give it a name.',
    'Pick a day.',
    'Pick a start time.'
  ])
  await expect(name).toBeFocused()
  await expect(name).toHaveAccessibleDescription('Give it a name.')
  // Each goes as its field is filled, and a second press goes to the next one.
  await name.fill('Session 0')
  await expect(form.locator('.missing')).toHaveCount(2)
  await name.press('Enter')
  await expect(form.getByLabel('Day', { exact: true })).toBeFocused()
  await form.getByLabel('Day', { exact: true }).fill('2031-03-04')
  await form.getByLabel(/^Starts/).fill('19:00')
  await expect(form.locator('.missing')).toHaveCount(0)
  expect(sent).toBe(0)
  await form.getByRole('button', { name: 'Add session' }).click()
  // Sent, it is shut, and the line under the list says so.
  await expect(page.locator('.add-row').getByRole('status')).toContainText('Added for')
  await expect(form).toHaveCount(0)
  expect(sent).toBe(1)
})

test('a survey with no title or question says so, and sends nothing', async ({ page }) => {
  let sent = 0
  await standIn(page, {
    ...asGm,
    'GET /me/survey-templates': { templates: [] },
    'GET /campaigns/lantern/surveys': { campaign: 'Lantern', surveys: [], players: 2 },
    'POST /campaigns/lantern/surveys': route => {
      sent += 1
      return route.fulfill({ json: {} })
    }
  })
  await page.goto('/campaigns/lantern/surveys')
  await page.getByRole('button', { name: 'Send to 2 players' }).click()
  await expect(page.locator('.missing')).toHaveText(['Give it a title.', 'Write the question.'])
  await expect(page.getByLabel('Title')).toBeFocused()
  expect(sent).toBe(0)
})

test('a session’s emptied day is asked for, not taken as nothing to save', async ({ page }) => {
  await standIn(page, { ...asGm, 'GET /sessions/s4/plan': session(4, WEEK) })
  await page.goto('/campaigns/lantern/sessions/s4')
  await page.getByRole('button', { name: 'Change time or place' }).click()
  const form = page.getByRole('form', { name: 'Change time or place' })
  const change = form.getByRole('button', { name: /^Change session/ })
  await form.getByLabel('Day', { exact: true }).fill('')
  await change.click()
  await expect(form.locator('.missing')).toHaveText(['Pick a day.'])
})
