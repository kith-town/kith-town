import { kitSettled, needlessScroll } from '@kithtown/gates/playwright'
import { expect, test } from '@playwright/test'
import { scanPages } from 'jrvs-works-ci/playwright/axe'

/**
 * The pages a signed-out visitor reaches: WCAG 2.2 AA (the family's axe scan,
 * `jrvs-works-ci/playwright/axe`, at a desktop and as a Pixel 7) and No
 * needless scrolling (`@kithtown/gates/playwright`), on every project.
 */
const PAGES = ['/', '/sign-in/?to=%2Ftables%2F', '/games/', '/about']

test('no accessibility violations', async ({ browser, baseURL }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'the scan emulates both devices itself')
  test.setTimeout(120_000)
  const { results, violations } = await scanPages({
    browser,
    baseURL: baseURL ?? '',
    pages: PAGES,
    settled: kitSettled
  })
  await testInfo.attach('a11y-report.json', {
    body: JSON.stringify(results, null, 2),
    contentType: 'application/json'
  })
  expect(violations, 'the attached a11y-report.json has the details').toEqual([])
})

for (const path of PAGES) {
  test(`${path} scrolls only when its content demands it`, async ({ page }) => {
    await page.goto(path)
    await kitSettled(page)
    expect(await needlessScroll(page)).toEqual([])
  })
}

test('a page for people who have signed in asks them to, then comes back to it', async ({
  page
}) => {
  await page.goto('/tables/')
  await expect(page).toHaveURL(/\/sign-in\/?\?to=%2Ftables%2F$/)
})
