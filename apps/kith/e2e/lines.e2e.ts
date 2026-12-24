import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

/** A campaign's lines and veils, for a player in it, with one added. */
test('anybody in a campaign adds to its lines and veils', async ({ page }) => {
  const lines = [{ id: 'a', kind: 'line', body: 'Spiders' }]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/lines': { lines, mayRemove: false },
    'POST /homes/lantern-road/lines': route => {
      lines.push({ id: 'b', ...route.request().postDataJSON() })
      return route.fulfill({ json: { lines, mayRemove: false } })
    }
  })
  await page.goto('/games/lantern-road#lines')
  const panel = page.locator('#lines')
  await expect(panel.getByRole('listitem')).toHaveText(['Spiders'])
  await expect(panel).toBeInViewport()
  await expect(panel.getByRole('link', { name: 'Lines and Veils' })).toBeVisible()
  await panel.getByRole('button', { name: 'Add a line or a veil' }).click()
  await panel.getByLabel('Add a subject').fill('Open wounds')
  await panel.getByLabel('Veil', { exact: true }).check()
  await panel
    .getByRole('button', { name: /^Add (line|veil)$/ })
    .last()
    .click()
  await expect(panel.getByRole('listitem')).toHaveText(['Spiders', 'Open wounds'])
  await expect(panel.getByRole('button', { name: /Remove/ })).toHaveCount(0)
})

test('somebody with a place in a campaign still forming has them, and one only interested doesn’t', async ({
  page
}) => {
  const forming = (mine: string) => ({
    ...CAMPAIGN_HOME,
    listing: { ...CAMPAIGN_HOME.listing, state: 'FORMING', mine },
    roster: []
  })
  let mine = 'interested'
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': route => route.fulfill({ json: { asOf: 0, home: forming(mine) } }),
    'GET /homes/lantern-road/lines': { lines: [], mayRemove: false }
  })
  await page.goto('/games/lantern-road')
  await expect(page.locator('#suggestions')).toBeVisible()
  await expect(page.locator('#lines')).toHaveCount(0)
  mine = 'in'
  await page.reload()
  await expect(page.locator('#lines')).toBeVisible()
})

test('a line taken off can be put back, and goes when the page is left', async ({ page }) => {
  let lines = [{ id: 'a', kind: 'line', body: 'Spiders' }]
  let asked = 0
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/lines': route => route.fulfill({ json: { lines, mayRemove: true } }),
    'DELETE /homes/lantern-road/lines/a': route => {
      asked += 1
      lines = []
      return route.fulfill({ json: { lines, mayRemove: true } })
    }
  })
  await page.goto('/games/lantern-road')
  const panel = page.locator('#lines')
  const remove = panel.getByRole('button', { name: 'Remove Spiders' })
  await remove.press('Enter')
  await expect(panel.getByRole('listitem')).toContainText('Removed.')
  // The keyboard is on Undo, and then back where it was.
  await page.keyboard.press('Enter')
  await expect(remove).toBeFocused()
  await expect(panel.getByRole('listitem')).toContainText('Spiders')
  expect(asked).toBe(0)
  await remove.click()
  await page.getByRole('link', { name: 'Agenda', exact: true }).first().click()
  await expect.poll(() => asked).toBe(1)
})

test('its GM changes the words of one, or makes a line a veil', async ({ page }) => {
  let lines = [
    { id: 'a', kind: 'line', body: 'Spiders' },
    { id: 'b', kind: 'line', body: 'Wounds' }
  ]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    // One brought over from a game site: nobody on its roster is its GM.
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canName: true, roster: [] } },
    'GET /homes/lantern-road/lines': { lines, mayRemove: true },
    'PUT /homes/lantern-road/lines/a': route => {
      const now = route.request().postDataJSON()
      if (now.body === 'Wounds')
        return route.fulfill({
          status: 409,
          json: { error: { code: 'conflict', message: 'That subject is on the list already.' } }
        })
      lines = [{ id: 'a', ...now }, lines[1]!]
      return route.fulfill({ json: { lines, mayRemove: true } })
    }
  })
  await page.goto('/games/lantern-road#lines')
  const panel = page.locator('#lines')
  await panel.getByRole('button', { name: 'Edit Spiders' }).click()
  const form = panel.getByRole('form', { name: 'Edit Spiders' })
  await expect(form.getByLabel('Subject')).toBeFocused()
  await form.getByLabel('Subject').fill('Wounds')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toContainText('That subject is on the list already.')
  await form.getByLabel('Subject').fill('Big spiders')
  await form.getByLabel('Veil', { exact: true }).check()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  await expect(panel.getByRole('listitem').last()).toContainText('Big spiders')
  await expect(panel.getByRole('button', { name: 'Edit Big spiders' })).toBeFocused()
})
