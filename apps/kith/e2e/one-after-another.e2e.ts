import { expect, type Page, test } from '@playwright/test'
import { me, plan, tables, upcoming, WEEK } from './lantern'
import { failed, SIGNED_IN, standIn, type Answers } from './stand-in'

/**
 * A second press on a page goes through while the first is still being saved. Kith.town answers
 * slowly here: a save has taken four seconds, and the next press in that time used to do nothing.
 */
const SLOW_MS = 1_200
const NAMES = ['Bram', 'Cleo', 'Dov']

const slowly = () => new Promise(done => setTimeout(done, SLOW_MS))
const person = (name: string) => ({ id: name, name, avatarUrl: null })

/** The Lantern Road's Party tab and People, whose seats change as they are told to. */
async function party(page: Page, refuses?: string) {
  const ghosts = new Set<string>()
  let readsAreSlow = false
  const asking = new Set(['Esme', 'Finn'])
  const members = () => ({
    invited: [],
    joining: [...asking].map(name => ({
      id: name,
      person: person(name),
      message: null,
      askedAt: WEEK - 1_000_000
    })),
    full: false,
    acceptingSignups: true,
    asks: SIGNED_IN.user.id,
    signups: [],
    members: [
      { person: SIGNED_IN.user, role: 'gm', characterName: null, ghost: false, bot: false },
      ...NAMES.map(name => ({
        person: person(name),
        role: 'player',
        characterName: null,
        ghost: ghosts.has(name),
        bot: false
      }))
    ]
  })
  const answers: Answers = {
    'GET /session': { ...SIGNED_IN, runsTable: true, circlesRun: 1 },
    'GET /me': me,
    'GET /me/tables': tables,
    'GET /campaigns/lantern/plan': plan([upcoming(4, WEEK)]),
    'GET /campaigns/lantern/members': async route => {
      const json = members()
      if (readsAreSlow) await slowly()
      return route.fulfill({ json })
    },
    'GET /me/people': route =>
      route.fulfill({
        json: {
          people: NAMES.map(name => ({
            person: person(name),
            tables: [
              {
                id: 'lantern',
                name: 'The Lantern Road',
                role: 'player',
                ghost: ghosts.has(name),
                signedUp: false
              }
            ],
            played: 0,
            attended: 0,
            lastOut: null,
            dms: 'open',
            botDms: true,
            bot: false,
            characters: [],
            charactersAway: []
          }))
        }
      })
  }
  for (const name of NAMES)
    answers[`PUT /campaigns/lantern/members/${name}`] = async route => {
      await slowly()
      if (name === refuses) return failed(route)
      if (route.request().postDataJSON().ghost) ghosts.add(name)
      else ghosts.delete(name)
      return route.fulfill({ json: members() })
    }
  for (const name of asking)
    answers[`PUT /asks/${name}`] = async route => {
      await slowly()
      asking.delete(name)
      return route.fulfill({ json: { outcome: 'let-in', message: `${name} is in.` } })
    }
  await standIn(page, answers)
  return {
    ghosts,
    asking,
    slowReads: () => {
      readsAreSlow = true
    }
  }
}

const makeGhost = async (page: Page, name: string) => {
  await page.getByRole('button', { name: `More for ${name}` }).click()
  await page.getByRole('button', { name: /Make a ghost/ }).click()
}
const under = (page: Page, name: string) =>
  page.getByRole('button', { name: new RegExp(`^Bring back ${name}`) })

for (const [where, path] of [
  ['People', '/people'],
  ['the Party tab', '/campaigns/lantern/party']
] as const) {
  test(`${where} makes one ghost after another, with no wait and no reload`, async ({ page }) => {
    const { ghosts } = await party(page)
    await page.goto(path)
    for (const name of NAMES) {
      await makeGhost(page, name)
      // At once, whatever is still being saved.
      await expect(under(page, name)).toBeVisible({ timeout: SLOW_MS / 2 })
    }
    await expect(page.getByText(/^Dov is a ghost/)).toBeVisible()
    expect([...ghosts]).toEqual(NAMES)
    // And back, from the same page.
    await under(page, 'Bram').click()
    await under(page, 'Cleo').click()
    await expect(page.getByRole('button', { name: 'More for Cleo' })).toBeVisible()
    await expect.poll(() => [...ghosts]).toEqual(['Dov'])
  })

  test(`${where} puts back the one Kith.town refused, and says who`, async ({ page }) => {
    const { ghosts } = await party(page, 'Bram')
    await page.goto(path)
    await makeGhost(page, 'Bram')
    await makeGhost(page, 'Cleo')
    await expect(page.getByText(/^Cleo is a ghost/)).toBeVisible()
    await expect(page.getByText(/^Bram: /)).toBeVisible()
    await expect(page.getByRole('button', { name: 'More for Bram' })).toBeVisible()
    await expect(under(page, 'Cleo')).toBeVisible()
    expect([...ghosts]).toEqual(['Cleo'])
  })
}

test('one ask to join is answered after another', async ({ page }) => {
  const { asking } = await party(page)
  await page.goto('/campaigns/lantern/party')
  await page.getByRole('button', { name: 'Let them in: Esme' }).click()
  await page.getByRole('button', { name: 'Let them in: Finn' }).click({ timeout: SLOW_MS / 2 })
  await expect(page.getByText('Finn is in.')).toBeVisible()
  expect([...asking]).toEqual([])
})

test('leaving the site asks first while a change still waits its turn', async ({ page }) => {
  const { ghosts } = await party(page)
  await page.goto('/people')
  await makeGhost(page, 'Bram')
  await makeGhost(page, 'Cleo')
  // On another page of the site they are still sent, and still asked about.
  await page.getByRole('main').getByRole('link', { name: 'The Lantern Road' }).last().click()
  await expect(page).toHaveURL(/campaigns.lantern/)
  const asked = page.waitForEvent('dialog')
  await page.close({ runBeforeUnload: true })
  await (await asked).dismiss()
  await expect.poll(() => [...ghosts]).toEqual(['Bram', 'Cleo'])
})

test('a roster read before a change was saved does not undo it', async ({ page }) => {
  const { slowReads } = await party(page)
  await page.goto('/campaigns/lantern/party')
  await expect(page.getByRole('button', { name: 'More for Bram' })).toBeVisible()
  slowReads()
  // Her answer has the roster read again, halfway through his change.
  await page.getByRole('button', { name: 'Let them in: Esme' }).click()
  await page.waitForTimeout(SLOW_MS / 2)
  await makeGhost(page, 'Bram')
  await expect(page.getByText(/^Bram is a ghost/)).toBeVisible()
  await page.waitForTimeout(SLOW_MS)
  await expect(under(page, 'Bram')).toBeVisible()
})

test('one refused after its page was left is still said', async ({ page }) => {
  await party(page, 'Cleo')
  await page.goto('/people')
  await makeGhost(page, 'Bram')
  await makeGhost(page, 'Cleo')
  await page.getByRole('main').getByRole('link', { name: 'The Lantern Road' }).last().click()
  await expect(page).toHaveURL(/campaigns.lantern/)
  const said = page.getByRole('alert').filter({ hasText: 'Cleo: ' })
  await expect(said).toBeVisible()
  const wide = await page.evaluate<number>('document.documentElement.scrollWidth - innerWidth')
  expect(wide).toBeLessThanOrEqual(0)
  await said.getByRole('button', { name: 'Close' }).click()
  await expect(said).toBeHidden()
})
