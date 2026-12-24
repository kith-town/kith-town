import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { me, plan, tables, upcoming, WEEK } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

/** What a GM is told before a campaign stops, and what its page offers those who may write on it. */
for (const [state, button, says] of [
  ['HIATUS', 'Take a break', '2 planned sessions come off everybody’s calendar until you bring it'],
  ['CONCLUDED', 'Conclude campaign', 'It can’t be started again.']
] as const)
  test(`${button} says what it does, and waits for a yes`, async ({ page }) => {
    let sent: unknown
    const running = {
      ...plan([upcoming(4, WEEK), upcoming(5, WEEK * 2)]),
      nextStates: ['HIATUS', 'CONCLUDED']
    }
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /me/tables': tables,
      'GET /campaigns/lantern/plan': running,
      'POST /campaigns/lantern/transition': route => {
        sent = route.request().postDataJSON()
        return route.fulfill({ json: { ok: true, membersAdded: 0, plan: { ...running, state } } })
      }
    })
    await page.goto('/games/lantern/settings')
    await page.getByRole('button', { name: button }).click()
    const ask = page.locator('st-dialog[open]')
    await expect(ask).toContainText(says)
    // It has no Discord channel, so none is spoken of.
    await expect(ask).not.toContainText('Discord')
    expect(sent).toBeUndefined()
    await ask.getByRole('button', { name: button }).click()
    await expect.poll(() => sent).toEqual({ to: state })
  })

for (const canEdit of [true, false])
  test(`empty Pages and Links ${canEdit ? 'invite its GM to write' : 'are left out for a player'}`, async ({
    page
  }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canEdit, canName: canEdit } }
    })
    await page.goto('/games/lantern-road')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const shown = canEdit ? 1 : 0
    await expect(page.getByRole('button', { name: 'Write a page' })).toHaveCount(shown)
    await expect(page.getByRole('button', { name: 'Add a link' })).toHaveCount(shown)
    await expect(page.getByRole('heading', { name: 'Links', exact: true })).toHaveCount(shown)
  })

test('titles that differ only in a mark have their own addresses', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': { asOf: 0, home: { ...CAMPAIGN_HOME, canEdit: true, canName: true } }
  })
  await page.goto('/games/lantern-road')
  await page.getByRole('button', { name: 'Write a page' }).click()
  const link = page.getByRole('link', { name: 'Start writing' })
  await page.getByLabel('New page title').fill('ガス')
  const first = await link.getAttribute('href')
  await page.getByLabel('New page title').fill('カス')
  await expect(link).not.toHaveAttribute('href', first ?? '')
})

for (const [title, address] of [
  ['Règles de la maison', /\/lantern-road\/regles-de-la-maison/],
  ['Правила', /\/lantern-road\/page-[a-z0-9]+/],
  ['Глава 1', /\/lantern-road\/1-[a-z0-9]+/]
] as const)
  test(`a page called ${title} has an address`, async ({ page }) => {
    await standIn(page, {
      'GET /session': SIGNED_IN,
      'GET /me': me,
      'GET /homes/lantern-road': {
        asOf: 0,
        home: { ...CAMPAIGN_HOME, canEdit: true, canName: true }
      }
    })
    await page.goto('/games/lantern-road')
    await page.getByRole('button', { name: 'Write a page' }).click()
    await page.getByLabel('New page title').fill(title)
    await expect(page.getByRole('link', { name: 'Start writing' })).toHaveAttribute('href', address)
  })
