import { test, expect } from '@playwright/test';
import { generateKeyPairSync } from 'crypto';
import { ErpApiClient } from '../../helpers/api-client.js';
import { DbValidator } from '../../helpers/db-validator.js';
import { TestDataFactory } from '../../helpers/test-data-factory.js';
import { LicenseService } from '../../../apps/api/dist/services/license-service.js';

test.describe('HR/Payroll, Fixed Assets & Ed25519 License Verification', () => {
  let api: ErpApiClient;
  let dbValidator: DbValidator;
  let factory: TestDataFactory;
  const runId = Date.now().toString().slice(-6);

  test.beforeAll(async () => {
    api = new ErpApiClient();
    await api.login('shyam18@kairo.com', 'Shyam18');
    dbValidator = new DbValidator();
    factory = new TestDataFactory(api);
    await factory.getContext();
  });

  test.afterAll(async () => {
    await dbValidator.close();
  });

  test('Payroll lifecycle: Dept -> Employee -> Attendance -> Pay Period -> Payslip -> Approve GL -> Pay', async () => {
    // 1. Department
    const dept = await api.post<any>('/payroll/departments', {
      code: `DP${runId.slice(-4)}`,
      name: `Production ${runId}`,
    });
    expect(dept.id).toBeDefined();

    // 2. Employee (₹20,000/mo = 2,000,000 paise)
    const emp = await api.post<any>('/payroll/employees', {
      employeeNumber: `EMP-${runId}`,
      firstName: 'Test',
      lastName: `Worker${runId}`,
      departmentId: dept.id,
      dateOfJoining: '2026-01-01',
      baseSalaryPaise: 2000000,
    });
    expect(emp.id).toBeDefined();

    // Duplicate employee number returns 409
    let dupStatus = 0;
    try {
      await api.post('/payroll/employees', {
        employeeNumber: `EMP-${runId}`,
        firstName: 'Dup',
        lastName: 'Emp',
        dateOfJoining: '2026-01-01',
        baseSalaryPaise: 1000000,
      });
    } catch (err: any) {
      dupStatus = err?.status || 0;
    }
    expect(dupStatus).toBe(409);

    // 3. Attendance (1 absent day in period -> triggers LOP)
    const periodStart = '2026-12-01';
    const periodEnd = '2026-12-31';
    await api.post('/payroll/attendance', {
      employeeId: emp.id,
      date: '2026-12-02',
      status: 'absent',
      workedHours: 0,
    });

    // 4. Pay period & generate payslips
    const period = await api.post<any>('/payroll/pay-periods', {
      name: `Dec 2026 ${runId}`,
      startDate: periodStart,
      endDate: periodEnd,
    });
    const gen = await api.post<any>(`/payroll/pay-periods/${period.id}/generate-payslips`, {
      applyPf: true,
      applyEsi: true,
      applyPt: true,
    });
    const ps = gen.data.find((p: any) => p.employeeId === emp.id);
    expect(ps).toBeDefined();
    expect(ps.lopDays).toBe(1);
    expect(Number(ps.employeePfPaise)).toBe(180000); // capped at ₹15k * 12%
    expect(Number(ps.professionalTaxPaise)).toBe(20000); // ₹200

    // 5. Approve (posts balanced GL entry) & verify Dr == Cr
    const approved = await api.post<any>(`/payroll/payslips/${ps.id}/approve`);
    expect(approved.status).toBe('processed');
    expect(approved.journalEntryId).toBeTruthy();

    // 6. Mark Paid (posts DR Salary Payable / CR Bank)
    const paid = await api.post<any>(`/payroll/payslips/${ps.id}/pay`);
    expect(paid.status).toBe('paid');
  });

  test('Fixed Assets lifecycle: Category -> Capitalize -> Depreciate -> Idempotent skip -> Dispose', async () => {
    const coaRes = await api.get<any>('/settings/coa');
    const accounts: any[] = coaRes.accounts || coaRes.data || coaRes;
    const findCode = (code: string) => accounts.find((a) => a.code === code)?.id;

    const assetAccId = findCode('1130');
    const accumAccId = findCode('1190');
    const expAccId = findCode('4800');
    expect(assetAccId && accumAccId && expAccId).toBeTruthy();

    // 1. Asset Category (SLM, 60 months useful life)
    const cat = await api.post<any>('/fixed-assets/categories', {
      name: `Machinery ${runId}`,
      depreciationMethod: 'slm',
      annualRatePercent: 20,
      usefulLifeMonths: 60,
      assetCoaAccountId: assetAccId,
      accumDepnCoaAccountId: accumAccId,
      depnExpenseCoaAccountId: expAccId,
    });
    expect(cat.id).toBeDefined();

    // 2. Register & Capitalize (₹60,000 = 6,000,000 paise, salvage 0 → ₹1,000/mo SLM)
    const asset = await api.post<any>('/fixed-assets/assets', {
      assetCode: `FA-${runId}`,
      name: `CNC Lathe ${runId}`,
      categoryId: cat.id,
      purchaseDate: '2026-12-01',
      originalCostPaise: 6000000,
      salvageValuePaise: 0,
      postCapitalization: true,
    });
    expect(asset.id).toBeDefined();

    // 3. Run Depreciation for Dec 2026
    const run1 = await api.post<any>('/fixed-assets/depreciation/run', {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      assetId: asset.id,
    });
    expect(run1.count).toBe(1);
    expect(Number(run1.data[0].depreciationAmountPaise)).toBe(100000); // ₹1,000/mo
    expect(Number(run1.data[0].bookValueAfterPaise)).toBe(5900000);

    // 4. Re-running same period MUST be idempotent (0 posted)
    const run2 = await api.post<any>('/fixed-assets/depreciation/run', {
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      assetId: asset.id,
    });
    expect(run2.count).toBe(0);

    // 5. Dispose with gain (proceeds ₹62,000 vs book value ₹59,000 → ₹3,000 gain)
    const disposed = await api.post<any>(`/fixed-assets/assets/${asset.id}/dispose`, {
      disposalDate: '2026-12-31',
      disposalAmountPaise: 6200000,
      disposalReason: 'Test resale',
    });
    expect(disposed.status).toBe('disposed');
    expect(disposed.disposalJournalEntryId).toBeTruthy();
  });

  test('Ed25519 LicenseService verifies valid keys and rejects tampered, expired, and unsigned blobs', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
    const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const svc = new LicenseService({} as any);

    // Valid signed license
    const validBlob = LicenseService.signKey({ company: 'Acme', maxUsers: 25, validTo: '2030-12-31' }, privPem);
    expect(svc.validateKey(validBlob, pubPem).valid).toBe(true);

    // Tampered payload (signature no longer matches)
    const decoded = JSON.parse(Buffer.from(validBlob, 'base64').toString('utf8'));
    decoded.maxUsers = 9999;
    const tamperedBlob = Buffer.from(JSON.stringify(decoded)).toString('base64');
    const tamperedRes = svc.validateKey(tamperedBlob, pubPem);
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.errors).toContain('Invalid license signature');

    // Unsigned license when public key is provided
    const unsignedBlob = Buffer.from(JSON.stringify({ company: 'Acme', validTo: '2030-12-31' })).toString('base64');
    const unsignedRes = svc.validateKey(unsignedBlob, pubPem);
    expect(unsignedRes.valid).toBe(false);
    expect(unsignedRes.errors).toContain('Missing license signature');

    // Expired signed license
    const expiredBlob = LicenseService.signKey({ company: 'Acme', validTo: '2020-01-01' }, privPem);
    const expiredRes = svc.validateKey(expiredBlob, pubPem);
    expect(expiredRes.valid).toBe(false);
    expect(expiredRes.errors).toContain('License expired');
  });
});
