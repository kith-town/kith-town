import { expect, type Locator, type Page, type Route, test } from '@playwright/test'
import { CAMPAIGN_HOME } from './campaign-home'
import { SIGNED_IN, failed, standIn } from './stand-in'
import { wikiList, wikiPage } from './wiki-pages'

/** Writing a page of the wiki: nothing goes on one click, and nothing unsaved is lost. */
const PAGE = '/campaigns/lantern-road/wiki/bell'
const AT = '/homes/lantern-road/wiki/bell'

async function campaign(page: Page, over: Record<string, object> = {}) {
  const deletes: string[] = []
  const signOut = { fails: false }
  const lore = wikiPage({ title: 'The bell', slug: 'bell', body: 'The old bell.', mayRun: true })
  await standIn(page, {
    'GET /session': SIGNED_IN,
    'GET /homes/lantern-road': { asOf: 0, home: CAMPAIGN_HOME },
    'GET /homes/lantern-road/conduct': { campaign: null, gms: [] },
    'GET /homes/lantern-road/wiki': (route: Route) => route.fulfill({ json: wikiList([lore]) }),
    [`GET ${AT}`]: (route: Route) => route.fulfill({ json: lore }),
    [`PUT ${AT}`]: { slug: 'bell' },
    [`DELETE ${AT}`]: (route: Route) => {
      deletes.push(route.request().url())
      return failed(route)
    },
    ...over
  })
  // The sign-out's own answer: the front page.
  await page.route('**/console/logout', route =>
    signOut.fails
      ? failed(route)
      : route.fulfill({ status: 200, contentType: 'text/html', body: 'Signed out' })
  )
  return { deletes, lore, signOut }
}

const kept = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('kith.draft:')))

test('deleting a page asks first, and says when it fails', async ({ page }) => {
  const { deletes } = await campaign(page)
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByRole('button', { name: 'Delete the page' }).click()
  await expect(page.getByText('Delete The bell?')).toBeVisible()
  await page.locator('st-dialog').getByRole('button', { name: 'Cancel' }).click()
  expect(deletes).toHaveLength(0)
  await page.getByRole('button', { name: 'Delete the page' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('The page wasn’t deleted.')
  expect(deletes).toHaveLength(1)
})

test('unsaved writing survives a reload, and goes once saved or cancelled', async ({ page }) => {
  await campaign(page)
  const body = page.getByLabel('Page', { exact: true })
  const write = async () => {
    await page.getByRole('button', { name: 'Edit' }).click()
    await body.fill('The bell rang twice.')
  }
  await page.goto(PAGE)
  await write()
  await page.reload()
  await page.getByRole('button', { name: 'Continue your draft' }).click()
  await expect(body).toHaveValue('The bell rang twice.')
  await expect(page.getByText('not saved yet')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('The old bell.')).toBeVisible()
  expect(await kept(page)).toEqual([])

  await write()
  expect(await kept(page)).toHaveLength(1)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(body).toHaveCount(0)
  expect(await kept(page)).toEqual([])
})

test('saving while offline says so, and leaves the page to write on', async ({ page }) => {
  await campaign(page, {
    [`PUT ${AT}`]: (route: Route) => route.abort()
  })
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  const body = page.getByLabel('Page', { exact: true })
  await body.fill('The bell rang twice.')
  await page.context().setOffline(true)
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.notice.error')).toBeVisible()
  await expect(body).toBeEditable()
})

test('an answer that isn’t Kith.town’s opens no empty editor', async ({ page }) => {
  await campaign(page, {
    [`GET ${AT}`]: (route: Route) =>
      route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' })
  })
  await page.goto(PAGE)
  await expect(page.getByText('didn’t load.')).toBeVisible()
  await expect(page.getByLabel('Page', { exact: true })).toHaveCount(0)
})

test('a second tab shows the saved page, and never clears what the first writes', async ({
  page,
  context
}) => {
  await campaign(page)
  const second = await context.newPage()
  await campaign(second)
  const [mine, theirs] = [page, second].map(tab => tab.getByLabel('Page', { exact: true })) as [
    Locator,
    Locator
  ]
  const draft = () => page.evaluate(() => Object.values(localStorage).join())
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await second.goto(PAGE)
  await second.getByRole('button', { name: 'Edit' }).click()
  await mine.fill('The bell rang once.')
  // An editor nothing was written in has nothing of its own to clear.
  await second.getByRole('button', { name: 'Cancel' }).click()
  await expect(second.getByText('The old bell.')).toBeVisible()
  expect(await draft()).toContain('rang once')

  await second.reload()
  const resume = second.getByRole('button', { name: 'Continue your draft' })
  await expect(resume).toBeVisible()
  await expect(second.getByText('The old bell.')).toBeVisible()
  await expect(theirs).toHaveCount(0)
  await resume.click()
  await expect(theirs).toHaveValue('The bell rang once.')
  await mine.fill('The bell rang twice.')
  await second.getByRole('button', { name: 'Cancel' }).click()
  await expect(resume).toBeVisible()
  expect(await draft()).toContain('rang twice')
})

test('a draft says when the page has changed under it', async ({ page }) => {
  const { lore } = await campaign(page)
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('Mine.')
  lore.body = 'Somebody else’s.'
  lore.version = 'v2'
  await page.reload()
  await page.getByRole('button', { name: 'Continue your draft' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'Bram saved this page while you were writing.'
  )
  await expect(page.getByRole('alert')).toContainText('Somebody else’s.')
  await expect(page.getByRole('button', { name: 'Save mine instead' })).toBeVisible()
})

test('a page that changes while it is being written says so', async ({ page }) => {
  await page.clock.install()
  const { lore } = await campaign(page)
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('Mine.')
  await expect(page.getByRole('alert')).toHaveCount(0)
  lore.body = 'Somebody else’s.'
  lore.version = 'v2'
  // Coming back to the tab reads the page again.
  await page.clock.fastForward(60_000)
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))")
  await expect(page.getByRole('alert')).toContainText(
    'Bram saved this page while you were writing.'
  )
  await expect(page.getByRole('alert')).toContainText('Somebody else’s.')
  await expect(page.getByRole('button', { name: 'Save mine instead' })).toBeVisible()
  await expect(page.getByLabel('Page', { exact: true })).toHaveValue('Mine.')
})

for (const [what, method] of [
  ['saved', 'PUT'],
  ['deleted', 'DELETE']
] as const)
  test(`a page ${what} after its editor is left leaves no draft`, async ({ page }) => {
    let answer = () => {}
    const held = new Promise<void>(resolve => {
      answer = resolve
    })
    await campaign(page, {
      [`${method} ${AT}`]: async (route: Route) => {
        await held
        await route.fulfill({ json: { slug: 'bell', ok: true } })
      }
    })
    await page.goto(PAGE)
    await page.getByRole('button', { name: 'Edit' }).click()
    await page.getByLabel('Page', { exact: true }).fill('The bell rang twice.')
    expect(await kept(page)).toHaveLength(1)
    const asked = page.waitForRequest(request => request.method() === method)
    if (method === 'PUT') await page.getByRole('button', { name: 'Save', exact: true }).click()
    else {
      await page.getByRole('button', { name: 'Delete the page' }).click()
      await page.getByRole('button', { name: 'Delete', exact: true }).click()
    }
    await asked
    // Nothing typed while it saves, for the save to take away.
    if (method === 'PUT') await expect(page.getByLabel('Page', { exact: true })).not.toBeEditable()
    await page.getByRole('link', { name: 'Kith.town', exact: true }).first().click()
    await expect(page.getByLabel('Page', { exact: true })).toHaveCount(0)
    expect(await kept(page)).toHaveLength(1)
    answer()
    await expect.poll(() => kept(page)).toEqual([])
    expect(new URL(page.url()).pathname).toBe('/')
  })

test('a page reopened before its save lands stops saying it is not saved', async ({ page }) => {
  let answer = () => {}
  const held = new Promise<void>(resolve => {
    answer = resolve
  })
  const { lore } = await campaign(page, {
    [`PUT ${AT}`]: async (route: Route) => {
      await held
      const sent = route.request().postDataJSON() as { title: string }
      Object.assign(lore, sent, { title: sent.title.trim(), version: 'v2' })
      await route.fulfill({ json: { slug: 'bell' } })
    }
  })
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Title').fill('The old bell ')
  const body = page.getByLabel('Page', { exact: true })
  await body.fill('The bell rang twice.')
  const asked = page.waitForRequest(request => request.method() === 'PUT')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await asked
  await page.getByRole('link', { name: 'Kith.town', exact: true }).first().click()
  await expect(body).toHaveCount(0)
  await page.goBack()
  await page.getByRole('button', { name: 'Continue your draft' }).click()
  await expect(page.getByText('not saved yet')).toBeVisible()
  // Written on while it saves: only this is new once it lands.
  await body.fill('The bell rang thrice.')
  answer()
  await expect(page.getByText('not saved yet')).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(body).toHaveValue('The bell rang thrice.')
  expect(await kept(page)).toHaveLength(1)
  await body.fill('The bell rang twice.')
  await expect.poll(() => kept(page)).toEqual([])
})

test('signing out from the header takes unsaved writing away, once it has worked', async ({
  page
}) => {
  const { signOut } = await campaign(page)
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('The bell rang twice.')
  const leave = async () => {
    await page.getByRole('button', { name: 'Ada' }).click()
    await page.getByRole('button', { name: 'Sign out' }).click()
  }
  signOut.fails = true
  await leave()
  await expect(page.getByRole('alert')).toContainText('Kith.town couldn’t sign you out')
  expect(await kept(page)).toHaveLength(1)
  signOut.fails = false
  await leave()
  await expect(page).toHaveURL(url => url.pathname === '/')
  expect(await kept(page)).toEqual([])
})

test('a draft is one account’s, and signing out takes it away', async ({ page }) => {
  let user = SIGNED_IN.user
  const { signOut } = await campaign(page, {
    'GET /session': ((route: { fulfill(o: object): unknown }) =>
      route.fulfill({ json: { ...SIGNED_IN, user } })) as object
  })
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('Ada’s secret.')
  user = { ...user, id: 'person-2', name: 'Grace' }
  await page.reload()
  await expect(page.getByText('The old bell.')).toBeVisible()
  await expect(page.getByLabel('Page', { exact: true })).toHaveCount(0)
  expect(await kept(page)).toHaveLength(1)
  await page.goto('/account')
  signOut.fails = true
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('alert')).toContainText('Kith.town couldn’t sign you out')
  expect(await kept(page)).toHaveLength(1)
  signOut.fails = false
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  expect(await kept(page)).toEqual([])
})

test('an open editor hands nothing to another account signed in from another tab', async ({
  page
}) => {
  await page.clock.install()
  let user = SIGNED_IN.user
  await campaign(page, {
    'GET /session': (route: Route) => route.fulfill({ json: { ...SIGNED_IN, user } })
  })
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  const body = page.getByLabel('Page', { exact: true })
  await body.fill('Ada’s secret.')
  user = { ...user, id: 'person-2', name: 'Grace' }
  await page.clock.fastForward(60_000)
  await page.evaluate("window.dispatchEvent(new Event('visibilitychange'))")
  await expect(page.getByRole('button', { name: 'Grace' })).toBeVisible()
  await expect(body).not.toHaveValue('Ada’s secret.')
  expect((await kept(page)).filter(key => key.includes('person-2'))).toEqual([])
})

test('an email account that could not be signed out keeps its writing', async ({ page }) => {
  await campaign(page)
  let fails = true
  await page.route('**/auth/session/', route =>
    route.fulfill({ json: { person: 'account:1', name: 'Ada' } })
  )
  await page.route('**/auth/sign-out/', route =>
    fails ? failed(route) : route.fulfill({ status: 204 })
  )
  await page.goto(PAGE)
  await page.getByRole('button', { name: 'Edit' }).click()
  await page.getByLabel('Page', { exact: true }).fill('The bell rang twice.')
  await page.goto('/signed-in')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('alert')).toContainText('Kith.town couldn’t sign you out')
  expect(await kept(page)).toHaveLength(1)
  fails = false
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  expect(await kept(page)).toEqual([])
})
