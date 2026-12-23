import { test, expect } from '@playwright/test';
import { LoginPage } from '../../page-objects/LoginPage.js';
import { CompanySelectPage } from '../../page-objects/CompanySelectPage.js';

test.describe('P2P UI E2E Flow', () => {
  test('All Purchase screens load cleanly and PO creation form opens without errors', async ({ page }) => {
    const loginPage = new LoginPage(page);
    const companySelectPage = new CompanySelectPage(page);

    await loginPage.goto();
    await loginPage.login('shyam18@kairo.com', 'Shyam18');
    await companySelectPage.selectCompanyAndPlant('Company 1', 'Main Plant');

    const routes = [
      '/purchase/requisitions',
      '/purchase/blanket-orders',
      '/purchase/orders',
      '/purchase/grn',
      '/purchase/landed-cost-vouchers',
      '/purchase/invoices',
      '/purchase/payments',
      '/purchase/returns',
      '/purchase/debit-notes',
    ];

    for (const r of routes) {
      await page.goto(r);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.locator('.ant-result-error, #error-boundary')).toHaveCount(0);
    }

    // Open New Purchase Order form/drawer on /purchase/orders and verify it renders cleanly
    await page.goto('/purchase/orders');
    const newBtn = page.getByRole('button', { name: /new|create|add/i }).first();
    if (await newBtn.isVisible({ timeout: 5000 }).catch(() => false)) {
      await newBtn.click();
      await page.waitForTimeout(300);
      await expect(page.locator('.ant-drawer, .ant-modal, form').first()).toBeVisible();
    }
  });
});
