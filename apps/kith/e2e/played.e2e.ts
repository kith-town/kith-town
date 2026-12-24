import { expect, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { DAY, me, NOW, plan, session, tables } from './lantern'
import { SIGNED_IN, standIn } from './stand-in'

const seat = (userId: string, name: string, over: Record<string, unknown> = {}) => ({
  userId,
  name,
  intent: null,
  ghost: false,
  onRoster: true,
  excused: false,
  attended: true,
  corrected: false,
  note: null,
  ...over
})
const played = (over: Record<string, unknown> = {}) =>
  session(3, NOW - 2 * DAY, {
    state: 'PLAYED',
    roster: [
      seat('p-1', 'Cleo', { note: 'Late by an hour' }),
      seat('p-2', 'Sam', { intent: 'out', attended: false })
    ],
    can: {
      poll: false,
      lock: false,
      unlock: false,
      playWithout: false,
      change: false,
      cancel: false,
      restore: false,
      neverHappened: true,
      recap: true
    },
    ...over
  })
const log = { id: 7, author: 'person-1', authorName: 'Ada', body: 'The lamp went out.' }

test('who came is ticked on the session’s own page', async ({ page }) => {
  const said: unknown[] = []
  let sam = false
  let kit: boolean | null = null
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([]),
    'GET /sessions/s3/plan': route =>
      route.fulfill({
        json: played({
          roster: [
            seat('p-1', 'Cleo'),
            seat('p-2', 'Sam', { attended: sam, corrected: sam }),
            seat('p-3', 'Kit', { attended: kit })
          ]
        })
      }),
    'POST /sessions/s3/came': route => {
      const pressed = route.request().postDataJSON()
      said.push(pressed)
      if (pressed.userId === 'p-2') sam = pressed.came
      else kit = pressed.came
      return route.fulfill({ json: { came: pressed.came } })
    }
  })
  await page.goto('/games/lantern/sessions/s3')
  const main = page.locator('main')
  await expect(main).toContainText('Who came')
  await expect(main).not.toContainText('Who’s coming')
  await expect(main).toContainText('Kith.town guessed this from what people said.')
  await expect(main).toContainText('1 came.')
  await main.getByRole('checkbox', { name: 'Sam' }).check()
  await expect(main).toContainText('2 came.')
  expect(said).toEqual([{ userId: 'p-2', came: true }])
  // Nothing was written down about Kit: absent is said, and can be taken back.
  await main.getByRole('button', { name: 'Didn’t come' }).click()
  await expect(main).not.toContainText('Not written down')
  await main.getByRole('button', { name: 'Take it back' }).click()
  await expect(main).toContainText('Not written down')
  expect(said.slice(1)).toEqual([
    { userId: 'p-3', came: false },
    { userId: 'p-3', came: null }
  ])
})

test('a recap is written on the session’s page, kept while unsaved, and put right', async ({
  page
}) => {
  let logs: object[] = []
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([]),
    'GET /sessions/s3/plan': route => route.fulfill({ json: played({ logs }) }),
    'POST /sessions/s3/recap': route => {
      logs = [{ ...log, ...route.request().postDataJSON(), createdAt: NOW, mine: true }]
      return route.fulfill({ status: 201, json: { body: log.body } })
    },
    'PUT /sessions/s3/recap/7': route => {
      logs = [{ ...log, ...route.request().postDataJSON(), createdAt: NOW, mine: true }]
      return route.fulfill({ json: { body: 'x' } })
    }
  })
  await page.goto('/games/lantern/sessions/s3')
  const main = page.locator('main')
  await main.getByRole('button', { name: 'Write the recap' }).click()
  await main.getByLabel('What happened').fill('The lamp went out.')
  await page.reload()
  await main.getByRole('button', { name: 'Write the recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveValue('The lamp went out.')
  await main.getByRole('button', { name: 'Save the recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveCount(0)
  await expect(main).toContainText('The lamp went out.')
  await main.getByRole('button', { name: 'Change it' }).click()
  await expect(main).toContainText('If it’s already up in Discord, it stays there as it was.')
  await main.getByLabel('What happened').fill('The lamp stayed lit.')
  await main.getByRole('button', { name: 'Save the change' }).click()
  await expect(main).toContainText('The lamp stayed lit.')
  await main.getByRole('button', { name: 'Add another recap' }).click()
  await expect(main.getByLabel('What happened')).toHaveValue('')
})

test('the Inbox takes “no recap” for an answer', async ({ page }) => {
  let none = false
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /agenda': { asOf: NOW, rows: [] },
    'GET /me/inbox': route =>
      route.fulfill({
        json: {
          items: none
            ? []
            : [
                {
                  kind: 'recap',
                  id: 'recap:s3',
                  at: NOW - DAY,
                  circleId: 'a',
                  table: { id: 'lantern', name: 'The Lantern Road' },
                  session: { id: 's3', title: 'Session 3', startsAt: NOW - 2 * DAY }
                }
              ]
        }
      }),
    'PUT /sessions/s3/no-recap': route => {
      none = true
      return route.fulfill({ json: { asked: false } })
    }
  })
  await page.goto('/inbox')
  const main = page.locator('main')
  await expect(main.getByRole('button', { name: 'Write the recap' })).toBeVisible()
  await main.getByRole('button', { name: 'No recap for this one' }).click()
  await expect(main).toContainText('No recap for Session 3.')
  await expect(main.getByRole('button', { name: 'Write the recap' })).toHaveCount(0)
})

test('players read a recap under its past session', async ({ page }) => {
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /me': me,
    'GET /homes/lantern-road': {
      asOf: NOW,
      home: {
        ...CAMPAIGN_HOME,
        past: [
          {
            sessionId: 's3',
            number: 3,
            startsAt: NOW - 2 * DAY,
            title: null,
            recaps: [{ author: SIGNED_IN.user, body: 'The lamp went out.', writtenAt: NOW - DAY }]
          },
          { sessionId: 's2', number: 2, startsAt: NOW - 9 * DAY, title: 'Oil', recaps: [] }
        ]
      }
    }
  })
  await page.goto('/games/lantern-road/sessions')
  const past = page.locator('#past')
  await expect(past).toContainText('Session 3')
  await expect(past).not.toContainText('No name yet')
  await expect(past).not.toContainText('The lamp went out.')
  await expect(past.getByRole('button', { name: 'Read the recap' })).toHaveCount(1)
  await past.getByRole('button', { name: 'Read the recap' }).click()
  await expect(past).toContainText('The lamp went out.')
  await past.getByRole('button', { name: 'Close the recap' }).click()
  await expect(past).not.toContainText('The lamp went out.')
})
