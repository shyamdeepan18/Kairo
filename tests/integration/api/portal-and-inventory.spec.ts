import { test, expect } from '@playwright/test';
import { ErpApiClient } from '../../helpers/api-client.js';
import { TestDataFactory } from '../../helpers/test-data-factory.js';

const API_BASE = (process.env.API_URL || 'http://127.0.0.1:3000/api').replace(/\/$/, '');

async function portalFetch(path: string, opts: RequestInit = {}, token?: string) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(opts.headers as Record<string, string> || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, { ...opts, headers });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, data: json };
}

test.describe('GAP 11 Partner Portal & Inventory Batch/Serial Endpoints', () => {
  let api: ErpApiClient;
  let factory: TestDataFactory;
  const runId = Date.now().toString().slice(-6);
  let supplierUserId: string | null = null;
  let customerUserId: string | null = null;

  test.beforeAll(async () => {
    api = new ErpApiClient();
    await api.login('shyam18@kairo.com', 'Shyam18');
    factory = new TestDataFactory(api);
  });

  test.afterAll(async () => {
    // Clean up synthetic portal users created by this test (cascades sessions)
    if (supplierUserId) await api.delete(`/portal/admin/users/${supplierUserId}`).catch(() => {});
    if (customerUserId) await api.delete(`/portal/admin/users/${customerUserId}`).catch(() => {});
  });

  test('Inventory Batch & Serial Tracking APIs return tenant-scoped records', async () => {
    await factory.getContext();
    const batches = await api.get<{ data: any[] }>('/inventory/batches');
    expect(Array.isArray(batches.data)).toBe(true);

    const serials = await api.get<{ data: any[] }>('/inventory/serials');
    expect(Array.isArray(serials.data)).toBe(true);
  });

  test('Supplier & Customer Portal full lifecycle with strict security isolation', async () => {
    const ctx = await factory.getContext();
    const today = new Date().toISOString().slice(0, 10);

    // 1. Create a supplier & customer in the active company
    const sup = await api.post<any>(`/masters/${ctx.companyId}/suppliers`, {
      supplierCode: `PSUP-${runId}`,
      name: `Portal Test Supplier ${runId}`,
      supplierType: 'registered',
      email: `psup-${runId}@example.com`,
    });
    const supplierId = sup.supplier?.id ?? sup.id;

    const cust = await api.post<any>(`/masters/${ctx.companyId}/customers`, {
      customerCode: `PCUST-${runId}`,
      name: `Portal Test Customer ${runId}`,
      customerType: 'registered',
      email: `pcust-${runId}@example.com`,
    });
    const customerId = cust.customer?.id ?? cust.id;

    // 2. Internal admin provisions portal accounts
    const supEmail = `vendor-${runId}@portal-test.local`;
    const custEmail = `buyer-${runId}@portal-test.local`;
    const password = `Portal#${runId}`;

    const createdSupUser = await api.post<any>('/portal/admin/users', {
      partyType: 'supplier',
      partyId: supplierId,
      email: supEmail,
      fullName: `Vendor Rep ${runId}`,
      password,
    });
    supplierUserId = createdSupUser.id;
    expect(supplierUserId).toBeTruthy();

    const createdCustUser = await api.post<any>('/portal/admin/users', {
      partyType: 'customer',
      partyId: customerId,
      email: custEmail,
      fullName: `Buyer Rep ${runId}`,
      password,
    });
    customerUserId = createdCustUser.id;
    expect(customerUserId).toBeTruthy();

    // 3. Supplier logs into isolated portal auth
    const supLogin = await portalFetch('/portal/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: supEmail, password }),
    });
    expect(supLogin.status).toBe(200);
    const supToken = supLogin.data.accessToken as string;
    expect(supToken).toBeTruthy();
    expect(supLogin.data.user.partyType).toBe('supplier');

    // 4. SECURITY: Portal JWT must be BLOCKED from internal ERP endpoints
    const blockedInternal = await portalFetch('/purchase/orders', {}, supToken);
    expect(blockedInternal.status).toBe(403);

    const blockedAccounting = await portalFetch('/accounting/jv', {}, supToken);
    expect(blockedAccounting.status).toBe(403);

    // 5. SECURITY: Supplier JWT must be BLOCKED from Customer portal routes
    const blockedCrossParty = await portalFetch('/portal/customer/orders', {}, supToken);
    expect(blockedCrossParty.status).toBe(403);

    // 6. Supplier reads dashboard, POs, invoices, payments, statement
    expect((await portalFetch('/portal/supplier/dashboard', {}, supToken)).status).toBe(200);
    expect((await portalFetch('/portal/supplier/purchase-orders', {}, supToken)).status).toBe(200);
    expect((await portalFetch('/portal/supplier/invoices', {}, supToken)).status).toBe(200);
    expect((await portalFetch('/portal/supplier/payments', {}, supToken)).status).toBe(200);
    const supStmt = await portalFetch('/portal/supplier/statement', {}, supToken);
    expect(supStmt.status).toBe(200);
    expect(Array.isArray(supStmt.data.rows)).toBe(true);

    // 7. Supplier submits GST invoice metadata -> internal admin accepts it
    const invSub = await portalFetch('/portal/supplier/invoice-submissions', {
      method: 'POST',
      body: JSON.stringify({
        supplierInvoiceNumber: `VINV-${runId}`,
        supplierInvoiceDate: today,
        invoiceAmountPaise: 50000,
        notes: 'Test portal upload',
      }),
    }, supToken);
    expect(invSub.status).toBe(201);
    expect(invSub.data.status).toBe('pending_review');

    const reviewInv = await api.post<any>(`/portal/admin/invoice-submissions/${invSub.data.id}/review`, {
      status: 'accepted',
      reviewRemarks: 'Verified by AP',
    });
    expect(reviewInv.status).toBe('accepted');

    // 8. Customer logs into isolated portal auth
    const custLogin = await portalFetch('/portal/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: custEmail, password }),
    });
    expect(custLogin.status).toBe(200);
    const custToken = custLogin.data.accessToken as string;
    expect(custLogin.data.user.partyType).toBe('customer');

    // 9. SECURITY: Customer JWT blocked from Supplier routes & internal routes
    expect((await portalFetch('/portal/supplier/purchase-orders', {}, custToken)).status).toBe(403);
    expect((await portalFetch('/sales/invoices', {}, custToken)).status).toBe(403);

    // 10. Customer reads dashboard, orders, deliveries, invoices, receipts, statement
    expect((await portalFetch('/portal/customer/dashboard', {}, custToken)).status).toBe(200);
    expect((await portalFetch('/portal/customer/orders', {}, custToken)).status).toBe(200);
    const dns = await portalFetch('/portal/customer/deliveries', {}, custToken);
    expect(dns.status).toBe(200);
    for (const d of dns.data.data || []) {
      expect(d.cogsRatePaise).toBeUndefined();
      expect(d.cogsAmountPaise).toBeUndefined();
    }
    expect((await portalFetch('/portal/customer/invoices', {}, custToken)).status).toBe(200);
    expect((await portalFetch('/portal/customer/receipts', {}, custToken)).status).toBe(200);
    expect((await portalFetch('/portal/customer/statement', {}, custToken)).status).toBe(200);

    // 11. Customer submits payment claim -> internal admin verifies it
    const claim = await portalFetch('/portal/customer/payment-claims', {
      method: 'POST',
      body: JSON.stringify({
        paymentDate: today,
        amountPaise: 25000,
        paymentMode: 'neft',
        utrReference: `UTR${runId}`,
        notes: 'Test remittance',
      }),
    }, custToken);
    expect(claim.status).toBe(201);
    expect(claim.data.status).toBe('pending_verification');

    const verified = await api.post<any>(`/portal/admin/payment-claims/${claim.data.id}/review`, {
      status: 'verified',
      reviewRemarks: 'Matched bank statement',
    });
    expect(verified.status).toBe('verified');

    // 12. Admin disables supplier portal user -> subsequent login MUST fail with 401
    await api.patch(`/portal/admin/users/${supplierUserId}`, { isActive: false });
    const disabledLogin = await portalFetch('/portal/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: supEmail, password }),
    });
    expect(disabledLogin.status).toBe(401);
  });
});
