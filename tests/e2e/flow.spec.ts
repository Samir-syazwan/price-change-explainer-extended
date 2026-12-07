import { expect, test, type Page } from '@playwright/test'

const PASSWORD = 'Fake-E2E-Password-123'

async function signIn(page: Page, user: string) {
  await page.goto('/login')
  await page.getByLabel('User name').fill(user)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(url => !url.pathname.startsWith('/login'))
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL(/\/login/)
}

test('supplier submits, item manager approves, procurement sees the new cost and its reason', async ({ page }) => {
  // supplier
  await signIn(page, 'e2e.supplier')
  await expect(page.getByRole('heading', { name: 'My prices' })).toBeVisible()
  const item = page.getByLabel('Item')
  const options = await item.locator('option:not([disabled])').all()
  for (const o of options) {
    await item.selectOption((await o.getAttribute('value'))!)
    if (await page.getByText(/Current price: .* MYR/).isVisible()) break
  }
  await page.getByLabel('Currency').selectOption('MYR')
  const current = (await page.getByText(/Current price:/).textContent())!.match(/Current price: ([\d,.]+)/)![1]!.replace(/,/g, '')
  await page.getByLabel('New price', { exact: true }).fill((Number(current) * 1.06).toFixed(4))
  await page.getByLabel('Effective from').fill('2099-01-01')
  await page.getByLabel(/Reason for the change/).fill('E2E: zinc alloy price up 6% (supplier notice)')
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await expect(page.getByRole('status')).toContainText('Price sent')
  await expect(page.getByRole('cell', { name: /Waiting for review/ }).first()).toBeVisible()
  // the form refuses a bad price on the page already
  await page.getByLabel('New price', { exact: true }).fill('abc')
  await page.getByRole('button', { name: 'Send for approval' }).click()
  await expect(page.getByText(/Use a number like/)).toBeVisible()
  await signOut(page)

  // item manager
  await signIn(page, 'e2e.manager')
  await expect(page.getByRole('heading', { name: 'Review submitted prices' })).toBeVisible()
  const row = page.getByRole('row', { name: /zinc alloy/ })
  await row.getByRole('button', { name: 'Approve' }).click()
  await expect(page.getByRole('status')).toContainText('Approved')
  await signOut(page)

  // procurement
  await signIn(page, 'e2e.procurement')
  await page.getByLabel('Cost on').fill('2099-02-01')
  const changed = page.getByRole('row').filter({ hasText: 'item(s) changed' }).first()
  await expect(changed).toBeVisible()
  await changed.getByRole('link').click()
  await page.getByRole('button', { name: 'Explain this change' }).click()
  await expect(page.getByText('E2E: zinc alloy price up 6% (supplier notice)')).toBeVisible()
  await expect(page.getByText(/No AI answer/)).toBeVisible()  // no key in the test: rule-based answer
})

test('a supplier is sent away from the other roles\' pages', async ({ page }) => {
  await signIn(page, 'e2e.supplier')
  await page.goto('/review')
  await expect(page).toHaveURL(/\/supplier/)
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/supplier/)
})
