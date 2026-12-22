import { expect, test } from '@playwright/test'
import { SAFETY_CREDITS } from '../src/safety-credits'

test('About thanks everybody whose safety tools Kith uses, with a link to each', async ({
  page
}) => {
  await page.goto('/about')
  const thanks = page.locator('section', { hasText: 'Special thanks to' })
  for (const { name, by, href } of Object.values(SAFETY_CREDITS)) {
    const line = thanks.getByRole('listitem').filter({ hasText: name })
    await expect(line).toContainText(by)
    await expect(line.getByRole('link')).toHaveAttribute('href', href)
  }
})
