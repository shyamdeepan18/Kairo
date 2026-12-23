import { test, expect } from '@playwright/test';
import { ErpApiClient } from '../../helpers/api-client.js';
import { DbValidator } from '../../helpers/db-validator.js';
import { TestDataFactory } from '../../helpers/test-data-factory.js';

test.describe('GAP 5: Automated FEFO & Expired Batch Dispatch Rejection', () => {
  let api: ErpApiClient;
  let dbValidator: DbValidator;
  let factory: TestDataFactory;
  const runId = Date.now().toString().slice(-6);

  test.beforeAll(async () => {
    api = new ErpApiClient();
    await api.login('shyam18@kairo.com', 'Shyam18');
    dbValidator = new DbValidator();
    factory = new TestDataFactory(api);
  });

  test.afterAll(async () => {
    await dbValidator.close();
  });

  test('Blocks delivery approval when batch is expired and excludes it from FEFO recommendations', async () => {
    const ctx = await factory.getContext();
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

    // 1. Create batch-tracked finished item + customer + supplier
    const item = await factory.createItem(`FEFO-${runId}`, {
      itemType: 'finished',
      trackingType: 'batch',
      sellingPricePaise: 100000,
      purchaseRatePaise: 50000,
    });
    const customer = await factory.createCustomer(`FEFO-${runId}`);
    const supplier = await factory.createSupplier(`FEFO-${runId}`);

    // 2. Register the expired batch in item_batches (since GRN stores batchId/batchNumber but does not auto-create batch expiry rows)
    const batchNumber = `EXP-${runId}`;
    const [expiredBatch] = await dbValidator.sql`
      INSERT INTO item_batches (company_id, item_id, batch_number, expiry_date, qc_status, is_active)
      VALUES (${ctx.companyId}, ${item.id}, ${batchNumber}, ${yesterday}, 'approved', true)
      RETURNING id, batch_number AS "batchNumber", expiry_date AS "expiryDate"
    `;
    expect(expiredBatch).toBeDefined();

    // 3. Receive stock via GRN referencing the expired batch (movement-based!)
    const grnRes = await api.post<any>('/purchase/grns', {
      plantId: ctx.plantId,
      supplierId: supplier.id,
      warehouseId: ctx.warehouseId,
      postingDate: today,
      supplierDcNo: `DC-EXP-${runId}`,
      lines: [
        {
          itemId: item.id,
          uom: 'NOS',
          receivedQty: 10,
          acceptedQty: 10,
          ratePaise: 50000,
          batchId: expiredBatch.id,
          batchNumber: expiredBatch.batchNumber,
        },
      ],
    });
    const grn = grnRes.data || grnRes.grn || grnRes;
    await api.post(`/purchase/grns/${grn.id}/submit`);
    await api.post(`/purchase/grns/${grn.id}/approve`);

    // 4. Verify FEFO recommendations endpoint excludes the expired batch
    const fefo = await api.get<any>(
      `/sales/fefo-recommendations?itemId=${item.id}&warehouseId=${ctx.warehouseId}&qty=5&customerId=${customer.id}`
    );
    const recs: any[] = fefo.recommendations || fefo.batches || fefo.data || [];
    const foundExpiredInFefo = recs.some((r) => r.batchNumber === batchNumber);
    expect(foundExpiredInFefo).toBe(false);

    // 4. Create a Delivery Note referencing the expired batch & attempt approval
    const dnRes = await api.post<any>('/sales/deliveries', {
      plantId: ctx.plantId,
      customerId: customer.id,
      warehouseId: ctx.warehouseId,
      postingDate: today,
      lines: [
        {
          itemId: item.id,
          uom: 'NOS',
          deliveredQty: 2,
          ratePaise: 100000,
          batchId: expiredBatch.id,
          batchNumber: expiredBatch.batchNumber,
        },
      ],
    });
    const dn = dnRes.data || dnRes.delivery || dnRes;
    await api.post(`/sales/deliveries/${dn.id}/submit`);

    // Approval MUST fail with expired-batch error!
    let approveError = '';
    try {
      await api.post(`/sales/deliveries/${dn.id}/approve`);
    } catch (err: any) {
      approveError = String(err?.message || err?.data?.error || '');
    }
    expect(approveError.toLowerCase()).toContain('expired');
  });
});
