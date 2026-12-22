import { expect, test } from '@playwright/test'
import { SIGNED_IN, standIn } from './stand-in'

/** A session that moved or is off, told in the Inbox of a campaign with no Discord. */
const NOW = Math.floor(Date.now() / 1000)
const DAY = 86_400
const news = (id: string, what: 'moved' | 'changed' | 'called-off' | 'back-on', title: string) => ({
  kind: 'news',
  id: `news:${id}`,
  at: NOW - 120,
  circleId: 'a',
  table: { id: 'lantern', name: 'The Lantern Road' },
  what,
  newsId: id,
  session: { id: `s-${id}`, title, startsAt: NOW + 5 * DAY },
  from: what === 'moved' || what === 'called-off' ? NOW + 3 * DAY : null,
  endsAt: what === 'changed' ? NOW + 5 * DAY + 7200 : null,
  place: what === 'changed' ? 'Ada’s place' : null,
  canAnswer: true
})

test('the inbox says a session moved or is off, until Got it', async ({ page }) => {
  const items = [
    news('n1', 'moved', 'The Lantern Road, session 5'),
    news('n2', 'called-off', 'The Lantern Road, session 6'),
    news('n3', 'back-on', 'The Lantern Road, session 7'),
    news('n4', 'changed', 'The Lantern Road, session 8')
  ]
  let sent: unknown
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': { user: SIGNED_IN.user, circles: [] },
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': route => route.fulfill({ json: { asOf: NOW, items } }),
    'POST /sessions/s-n1/news-read': route => {
      sent = route.request().postDataJSON()
      items.shift()
      return route.fulfill({ json: { read: true } })
    }
  })
  await page.goto('/inbox')
  const rows = page.locator('.inbox > li')
  await expect(rows).toHaveCount(4)
  await expect(rows.nth(0)).toContainText('The Lantern Road, session 5 has moved')
  await expect(rows.nth(0)).toContainText('It was ')
  await expect(rows.nth(0).getByRole('link', { name: 'Say so on your Agenda' })).toBeVisible()
  await expect(rows.nth(1)).toContainText('The Lantern Road, session 6 is off')
  await expect(rows.nth(1)).toContainText('and had moved to')
  await expect(rows.nth(2)).toContainText('The Lantern Road, session 7 is back on')
  await expect(rows.nth(3)).toContainText('The Lantern Road, session 8 has changed')
  await expect(rows.nth(3)).toContainText('It’s at Ada’s place.')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  await rows.nth(0).getByRole('button', { name: 'Got it' }).click()
  await expect(rows).toHaveCount(3)
  expect(sent).toEqual({ newsId: 'n1' })
})
