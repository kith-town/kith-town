import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

/** A campaign's Safety tab: the kit's `<st-safety>` over Kith.town's own list. */
const SAFETY = '/campaigns/lantern-road/safety'

test('a player adds a line and a veil, and opens the tab from an old link', async ({ page }) => {
  const lines = [{ id: 'a', kind: 'line', body: 'Spiders' }]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/conduct': { campaign: null, gms: [] },
    'GET /homes/lantern-road/lines': route => route.fulfill({ json: { lines, mayRemove: false } }),
    'POST /homes/lantern-road/lines': route => {
      lines.push({ id: `b${lines.length}`, ...route.request().postDataJSON() })
      return route.fulfill({ json: { lines, mayRemove: false } })
    }
  })
  // The GM's notes have this address.
  await page.goto('/campaigns/lantern-road#lines')
  await expect(page).toHaveURL(/\/campaigns\/lantern-road\/safety#lines$/)
  const panel = page.getByRole('region', { name: 'Lines and veils' })
  await expect(panel.getByRole('listitem')).toHaveText(['Spiders'])
  await expect(panel).toBeInViewport()
  await expect(panel.getByRole('link', { name: 'Lines and Veils' })).toBeVisible()
  await panel.getByLabel('Add a subject').fill('Open wounds')
  await panel.getByRole('button', { name: 'Add as a veil' }).click()
  await expect(panel.getByRole('listitem')).toHaveText(['Spiders', 'Open wounds'])
  await expect(panel.getByLabel('Add a subject')).toBeFocused()
  await panel.getByText('Common ones to start from').click()
  await panel.getByRole('button', { name: 'Torture' }).click()
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('listitem')).toHaveText(['Spiders', 'Torture', 'Open wounds'])
  await expect(panel.getByRole('button', { name: /^(Edit|Remove)/ })).toHaveCount(0)
  expect(
    await page.evaluate('document.documentElement.scrollWidth - innerWidth')
  ).toBeLessThanOrEqual(0)
})

test('somebody with a place in a campaign still forming has the list, and one only interested doesn’t', async ({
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
    'GET /homes/lantern-road/conduct': { campaign: null, gms: [] },
    'GET /homes/lantern-road/lines': { lines: [], mayRemove: false }
  })
  await page.goto(SAFETY)
  await expect(page.locator('#suggestions')).toBeVisible()
  await expect(page.locator('st-safety')).toHaveCount(0)
  mine = 'in'
  await page.reload()
  await expect(page.getByRole('region', { name: 'Lines and veils' })).toBeVisible()
  await expect(page.locator('#suggestions')).toBeVisible()
})

test('somebody not in the campaign has no Safety tab', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': {
      asOf: 0,
      home: { ...CAMPAIGN_HOME, member: false, canName: false, roster: [] }
    },
    'GET /homes/lantern-road/conduct': { campaign: 'No spoilers.', gms: [] }
  })
  await page.goto(SAFETY)
  await expect(page).toHaveURL(/\/campaigns\/lantern-road$/)
  await expect(page.locator('#conduct')).toBeVisible()
  await expect(
    page.getByRole('navigation', { name: 'Campaign', exact: true }).getByText('Safety')
  ).toHaveCount(0)
})

test('its GM takes one off, puts it back, and changes another', async ({ page }) => {
  let lines = [
    { id: 'a', kind: 'line', body: 'Spiders' },
    { id: 'b', kind: 'line', body: 'Wounds' }
  ]
  const now = () => ({ json: { lines, mayRemove: true } })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    // One brought over from a game site: nobody on its roster is its GM.
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canName: true, roster: [] } },
    'GET /homes/lantern-road/conduct': { campaign: null, gms: [] },
    'GET /homes/lantern-road/lines': route => route.fulfill(now()),
    'POST /homes/lantern-road/lines': route => {
      lines = [...lines, { id: 'c', ...route.request().postDataJSON() }]
      return route.fulfill(now())
    },
    'DELETE /homes/lantern-road/lines/a': route => {
      lines = lines.filter(line => line.id !== 'a')
      return route.fulfill(now())
    },
    'PUT /homes/lantern-road/lines/b': route => {
      const next = route.request().postDataJSON()
      if (next.body === 'Spiders')
        return route.fulfill({
          status: 409,
          json: { error: { code: 'conflict', message: 'That subject is on the list already.' } }
        })
      lines = lines.map(line => (line.id === 'b' ? { id: 'b', ...next } : line))
      return route.fulfill(now())
    }
  })
  await page.goto(SAFETY)
  const panel = page.getByRole('region', { name: 'Lines and veils' })
  await panel.getByRole('button', { name: 'Remove Spiders' }).click()
  await expect(panel.getByRole('listitem')).toHaveCount(1)
  // The keyboard is on Undo.
  await expect(panel.getByRole('button', { name: 'Undo' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('listitem')).toHaveCount(2)
  await panel.getByRole('button', { name: 'Edit Wounds' }).click()
  const form = panel.getByRole('form', { name: 'Edit Wounds' })
  await expect(form.getByLabel('Subject')).toBeFocused()
  await form.getByLabel('Subject').fill('Spiders')
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toContainText('That subject is on the list already.')
  await form.getByLabel('Subject').fill('Open wounds')
  await form.getByLabel('Veil', { exact: true }).check()
  await form.getByRole('button', { name: 'Save' }).click()
  await expect(form).toHaveCount(0)
  await expect(panel.getByRole('listitem').last()).toContainText('Open wounds')
  await expect(panel.getByRole('button', { name: 'Edit Open wounds' })).toBeFocused()
  // Nobody has written a code of conduct: no box for one, for its GM either.
  await expect(page.locator('#conduct')).toHaveCount(0)
  await expect(page.locator('#suggestions')).toHaveCount(0)
})

test('a circle’s owner who plays under another GM manages the list, and has the suggestion box', async ({
  page
}) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canName: true } },
    'GET /homes/lantern-road/conduct': { campaign: null, gms: [] },
    'GET /homes/lantern-road/lines': {
      lines: [{ id: 'a', kind: 'line', body: 'Spiders' }],
      mayRemove: true
    }
  })
  await page.goto(SAFETY)
  await expect(page.getByRole('button', { name: 'Edit Spiders' })).toBeVisible()
  await expect(page.locator('#suggestions')).toBeVisible()
  await expect(page.getByText('Only your GM sees it was you.')).toBeVisible()
})
