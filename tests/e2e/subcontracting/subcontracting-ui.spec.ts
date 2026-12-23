import { test, expect } from '@playwright/test';
import { LoginPage } from '../../page-objects/LoginPage.js';
import { CompanySelectPage } from '../../page-objects/CompanySelectPage.js';

test.describe('Subcontracting, Inventory Tracking, Payroll & Fixed Assets UI E2E', () => {
  test('All manufacturing, portal, payroll, fixed-asset, and tracking screens load without errors', async ({ page }) => {
    const loginPage = new LoginPage(page);
    const companySelectPage = new CompanySelectPage(page);

    await loginPage.goto();
    await loginPage.login('shyam18@kairo.com', 'Shyam18');
    await companySelectPage.selectCompanyAndPlant('Company 1', 'Main Plant');

    const routes = [
      '/manufacturing/bom',
      '/manufacturing/orders',
      '/manufacturing/subcontracting',
      '/manufacturing/batches',
      '/manufacturing/work-centres',
      '/inventory/batches',
      '/inventory/serials',
      '/reports/manufacturing',
      '/accounting/fixed-assets',
      '/payroll',
      '/settings/print-templates',
      '/settings/integrations',
      '/settings/portal-users',
    ];

    for (const r of routes) {
      await page.goto(r);
      await page.waitForLoadState('domcontentloaded');
      await expect(page.locator('.ant-result-error, #error-boundary')).toHaveCount(0);
    }

    // Public partner portal login route
    await page.goto('/portal/login');
    await expect(page.getByText(/Kairo Partner Portal/i)).toBeVisible();
  });
});
