import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'

const ROWAN = { id: 'gm-1', name: 'Rowan', body: '## Be kind\n\nIt’s a game.' }

/** Codes of conduct: a campaign's page has its own and its GM's, and `/coc` has yours. */
test('a campaign’s page has its own code of conduct, and its GM’s', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/conduct': { campaign: 'No spoilers.', gms: [ROWAN] }
  })
  await page.goto('/games/lantern-road')
  const panel = page.locator('#conduct')
  await expect(panel.locator('summary')).toHaveText([
    'For this campaign',
    'From Rowan, for every campaign they run'
  ])
  await expect(panel.getByText('It’s a game.')).toBeHidden()
  await panel.getByText('From Rowan').click()
  await expect(panel.getByRole('heading', { name: 'Be kind' })).toBeVisible()
})

test('you write yours, and read those of the campaigns you play in', async ({ page }) => {
  let yours: string | null = null
  const playing = [
    { slug: 'lantern-road', name: 'The Lantern Road', campaign: 'No spoilers.', gms: [ROWAN] }
  ]
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me/conduct': route => route.fulfill({ json: { yours, playing } }),
    'PUT /me/conduct': route => {
      yours = route.request().postDataJSON().body
      return route.fulfill({ json: { yours, playing } })
    }
  })
  await page.goto('/coc')
  await expect(page.getByRole('heading', { name: 'From Rowan' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'For The Lantern Road' })).toBeVisible()
  await page.getByRole('button', { name: 'Write yours' }).click()
  const words = page.getByLabel('Your code of conduct')
  await words.fill('[Tools](https://example.com/a?b="c") and [not this](javascript:alert)')
  await expect(page.getByRole('link', { name: 'Tools' })).toHaveAttribute(
    'href',
    'https://example.com/a?b=%22c%22'
  )
  await expect(page.getByRole('link', { name: 'not this' })).toHaveCount(0)
  await words.fill('Bring snacks.')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Change it' })).toBeVisible()
  await expect(page.getByText('Bring snacks.')).toBeVisible()
})
