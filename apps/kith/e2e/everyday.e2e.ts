import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, standIn } from './stand-in'
import { DAY, me, NOW, row, tables, WEEK } from './lantern'

/** The pages somebody opens every day: the Agenda's month, and the Inbox's two groups. */

test('the month holds what was played, and goes back while there is more', async ({ page }) => {
  const asked: number[] = []
  const quorum = { ...row(4, WEEK).quorum, rule: 'quorum', required: 3 }
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /agenda': { asOf: NOW, rows: [row(4, WEEK, { role: 'player', quorum })] },
    'GET /agenda/past': route => {
      const query = new URL(route.request().url()).searchParams
      const [from, to] = [Number(query.get('from')), Number(query.get('to'))]
      asked.push(from)
      const played = {
        sessionId: 'old',
        title: 'The Lantern Road — Session 3',
        startsAt: from + 9 * DAY,
        campaignId: 'lantern',
        campaignName: 'The Lantern Road',
        role: 'player'
      }
      // The month before this one is the first they played.
      const before = to < NOW
      return route.fulfill({ json: { rows: before ? [played] : [], earlier: !before } })
    }
  })
  // Three answers side by side, where a row has them.
  await page.goto('/agenda')
  const [first, last] = await Promise.all(
    [/^In$/, /^Out$/].map(name =>
      page.locator('.session-row').getByRole('button', { name }).boundingBox()
    )
  )
  expect(first?.y).toBe(last?.y)
  await page.goto('/agenda?view=month')
  const earlier = page.getByRole('button', { name: 'Earlier month' })
  await earlier.click()
  await expect(page.locator('.month-list')).toContainText('Session 3')
  await expect(page.getByText('1 session', { exact: true })).toBeVisible()
  await expect(earlier).toBeDisabled()
  expect(new Set(asked).size).toBe(2)
})

test('the Inbox puts people first, and a line or veil names nobody', async ({ page }) => {
  let read: unknown
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/lines': { lines: [], mayRemove: true },
    'GET /me/inbox': {
      items: [
        {
          kind: 'lines',
          id: 'lines:lantern',
          at: NOW,
          suggestionId: 'n1',
          game: 'The Lantern Road',
          circleId: null,
          table: { id: 'lantern-road', name: 'The Lantern Road' }
        },
        {
          kind: 'on-hold',
          id: 'on-hold:s4',
          at: NOW - DAY,
          session: { id: 's4', title: 'The Lantern Road — Session 4', startsAt: WEEK },
          circleId: null,
          table: { id: 'lantern-road', name: 'The Lantern Road' },
          out: ['Cleo'],
          outKey: 'k',
          saidIn: 0,
          roster: 4,
          tellsDiscord: false
        }
      ]
    },
    'PUT /suggestions/n1': route => {
      read = route.request().postDataJSON()
      return route.fulfill({ json: { ok: true } })
    }
  })
  await page.goto('/inbox')
  const main = page.locator('main')
  await expect(main.getByRole('heading', { level: 2 })).toHaveText([
    'Someone is waiting',
    'When you have time'
  ])
  await expect(main).toContainText('New line or veil in The Lantern Road')
  // Nothing goes to Discord, so the question doesn't say it does.
  await main.getByRole('button', { name: 'Call off session' }).click()
  const ask = page.locator('st-confirm[open]')
  await expect(ask).toContainText('put it back')
  await expect(ask).not.toContainText('Discord')
  await ask.getByRole('button', { name: 'Keep session' }).click()
  await main.getByRole('button', { name: /^Open the list/ }).click()
  await expect(page).toHaveURL(/\/games\/lantern-road\/safety$/)
  expect(read).toEqual({ read: true })
})
