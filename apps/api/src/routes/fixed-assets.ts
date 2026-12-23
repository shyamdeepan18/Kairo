import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  db,
  assetCategories,
  fixedAssets,
  depreciationSchedules,
  chartOfAccounts,
  plants,
  purchaseInvoices,
} from '@erp/db';
import { authorize } from '../middleware/authorize.js';
import { resolveTenantContext, tenant } from '../middleware/tenant-context.js';
import { byTenantId, inTenant } from '../db/tenant-query.js';
import { stripServerOwned } from '../db/dto.js';
import { assertOwned } from '../db/fk-ownership.js';
import { fiscalPeriod } from '../services/posting-engine.js';

const categorySchema = z.object({
  name: z.string().min(1).max(255),
  description: z.string().optional().nullable(),
  depreciationMethod: z.enum(['slm', 'wdv']).default('slm'),
  annualRatePercent: z.number().min(0).max(100),
  usefulLifeMonths: z.number().int().positive().optional().nullable(),
  assetCoaAccountId: z.string().uuid(),
  accumDepnCoaAccountId: z.string().uuid(),
  depnExpenseCoaAccountId: z.string().uuid(),
}).strict();

const assetCreateSchema = z.object({
  assetCode: z.string().min(1).max(50),
  name: z.string().min(1).max(255),
  description: z.string().optional().nullable(),
  categoryId: z.string().uuid(),
  plantId: z.string().uuid().optional().nullable(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  purchaseInvoiceId: z.string().uuid().optional().nullable(),
  originalCostPaise: z.number().int().positive(),
  salvageValuePaise: z.number().int().min(0).default(0),
  depreciationMethod: z.enum(['slm', 'wdv']).optional(),
  annualRatePercent: z.number().min(0).max(100).optional(),
  usefulLifeMonths: z.number().int().positive().optional().nullable(),
  depreciationStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  location: z.string().max(255).optional().nullable(),
  serialNumber: z.string().max(100).optional().nullable(),
  warrantyExpiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  postCapitalization: z.boolean().default(false),
  creditCategory: z.enum(['bank', 'accounts_payable']).default('bank'),
}).strict();

const depnRunSchema = z.object({
  periodStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  assetId: z.string().uuid().optional(),
}).strict();

const disposeSchema = z.object({
  disposalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  disposalAmountPaise: z.number().int().min(0).default(0),
  disposalReason: z.string().max(1000).optional().nullable(),
  writeOff: z.boolean().default(false),
}).strict();

function computeMonthlyDepreciationPaise(asset: {
  depreciationMethod: 'slm' | 'wdv';
  originalCostPaise: number;
  salvageValuePaise: number;
  currentBookValuePaise: number;
  annualRatePercent: string | number;
  usefulLifeMonths: number | null;
}): number {
  const remaining = Number(asset.currentBookValuePaise) - Number(asset.salvageValuePaise);
  if (remaining <= 0) return 0;

  const rate = Number(asset.annualRatePercent || 0);
  const depreciableBase = Math.max(0, Number(asset.originalCostPaise) - Number(asset.salvageValuePaise));
  let monthly = 0;

  if (asset.depreciationMethod === 'slm') {
    if (asset.usefulLifeMonths && asset.usefulLifeMonths > 0) {
      monthly = Math.round(depreciableBase / asset.usefulLifeMonths);
    } else {
      monthly = Math.round((depreciableBase * rate) / 100 / 12);
    }
  } else {
    monthly = Math.round((Number(asset.currentBookValuePaise) * rate) / 100 / 12);
  }

  return Math.max(0, Math.min(monthly, remaining));
}

export default async function fixedAssetsRoutes(app: FastifyInstance) {
  const baseAuth = [app.authenticate, resolveTenantContext];

  // ── Asset Categories ───────────────────────────────────────────────────────
  app.get('/categories', { preHandler: [...baseAuth, authorize('accounting.assetcategory.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db.select().from(assetCategories).where(inTenant(assetCategories, companyId)).orderBy(asc(assetCategories.name));
    return { data: rows };
  });

  app.post('/categories', { preHandler: [...baseAuth, authorize('accounting.assetcategory.manage')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = categorySchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid asset category', issues: parsed.error.issues });
    const d = parsed.data;
    await assertOwned(chartOfAccounts, d.assetCoaAccountId, companyId, 'Asset COA account');
    await assertOwned(chartOfAccounts, d.accumDepnCoaAccountId, companyId, 'Accumulated depreciation account');
    await assertOwned(chartOfAccounts, d.depnExpenseCoaAccountId, companyId, 'Depreciation expense account');
    const [row] = await db.insert(assetCategories).values({
      companyId,
      name: d.name,
      description: d.description ?? null,
      depreciationMethod: d.depreciationMethod,
      annualRatePercent: d.annualRatePercent.toFixed(2),
      usefulLifeMonths: d.usefulLifeMonths ?? null,
      assetCoaAccountId: d.assetCoaAccountId,
      accumDepnCoaAccountId: d.accumDepnCoaAccountId,
      depnExpenseCoaAccountId: d.depnExpenseCoaAccountId,
      createdBy: request.user.id,
      updatedBy: request.user.id,
    }).returning();
    return reply.code(201).send(row);
  });

  // ── Fixed Assets ───────────────────────────────────────────────────────────
  app.get('/assets', { preHandler: [...baseAuth, authorize('accounting.asset.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: fixedAssets.id,
        assetCode: fixedAssets.assetCode,
        name: fixedAssets.name,
        categoryId: fixedAssets.categoryId,
        categoryName: assetCategories.name,
        purchaseDate: fixedAssets.purchaseDate,
        originalCostPaise: fixedAssets.originalCostPaise,
        salvageValuePaise: fixedAssets.salvageValuePaise,
        depreciationMethod: fixedAssets.depreciationMethod,
        annualRatePercent: fixedAssets.annualRatePercent,
        usefulLifeMonths: fixedAssets.usefulLifeMonths,
        accumulatedDepreciationPaise: fixedAssets.accumulatedDepreciationPaise,
        currentBookValuePaise: fixedAssets.currentBookValuePaise,
        lastDepreciationDate: fixedAssets.lastDepreciationDate,
        location: fixedAssets.location,
        serialNumber: fixedAssets.serialNumber,
        status: fixedAssets.status,
        disposalDate: fixedAssets.disposalDate,
        disposalAmountPaise: fixedAssets.disposalAmountPaise,
      })
      .from(fixedAssets)
      .innerJoin(assetCategories, eq(fixedAssets.categoryId, assetCategories.id))
      .where(inTenant(fixedAssets, companyId))
      .orderBy(asc(fixedAssets.assetCode));
    return { data: rows };
  });

  app.get('/assets/:id', { preHandler: [...baseAuth, authorize('accounting.asset.view')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const [asset] = await db.select().from(fixedAssets).where(byTenantId(fixedAssets, id, companyId)).limit(1);
    if (!asset) return reply.code(404).send({ error: 'Fixed asset not found' });
    const schedules = await db
      .select()
      .from(depreciationSchedules)
      .where(eq(depreciationSchedules.assetId, asset.id))
      .orderBy(desc(depreciationSchedules.periodStart));
    return reply.send({ ...asset, schedules });
  });

  app.post('/assets', { preHandler: [...baseAuth, authorize('accounting.asset.create')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = assetCreateSchema.safeParse(stripServerOwned(request.body));
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid fixed asset', issues: parsed.error.issues });
    const d = parsed.data;
    if (d.salvageValuePaise >= d.originalCostPaise) {
      return reply.code(400).send({ error: 'Salvage value must be less than original cost' });
    }
    await assertOwned(plants, d.plantId, companyId, 'Plant');
    await assertOwned(purchaseInvoices, d.purchaseInvoiceId, companyId, 'Purchase invoice');

    const created = await db.transaction(async (tx) => {
      const [cat] = await tx.select().from(assetCategories).where(byTenantId(assetCategories, d.categoryId, companyId)).limit(1);
      if (!cat) throw Object.assign(new Error('Asset category not found in active company'), { statusCode: 400 });

      const [asset] = await tx.insert(fixedAssets).values({
        companyId,
        plantId: d.plantId ?? null,
        assetCode: d.assetCode.trim(),
        name: d.name.trim(),
        description: d.description ?? null,
        categoryId: cat.id,
        purchaseDate: d.purchaseDate,
        purchaseInvoiceId: d.purchaseInvoiceId ?? null,
        originalCostPaise: d.originalCostPaise,
        salvageValuePaise: d.salvageValuePaise,
        depreciationMethod: d.depreciationMethod ?? cat.depreciationMethod,
        annualRatePercent: d.annualRatePercent != null ? d.annualRatePercent.toFixed(2) : cat.annualRatePercent,
        usefulLifeMonths: d.usefulLifeMonths ?? cat.usefulLifeMonths,
        accumulatedDepreciationPaise: 0,
        currentBookValuePaise: d.originalCostPaise,
        depreciationStartDate: d.depreciationStartDate ?? d.purchaseDate,
        location: d.location ?? null,
        serialNumber: d.serialNumber ?? null,
        warrantyExpiryDate: d.warrantyExpiryDate ?? null,
        status: 'active',
        createdBy: request.user.id,
        updatedBy: request.user.id,
      }).returning();

      if (d.postCapitalization) {
        const postingDate = new Date(`${d.purchaseDate}T00:00:00`);
        const { fiscalYear, period } = fiscalPeriod(postingDate);
        await app.postingEngine.post(tx, {
          companyId,
          plantId: d.plantId ?? undefined,
          documentType: 'fixed_asset.capitalize',
          documentId: asset.id,
          documentNumber: asset.assetCode,
          postingDate,
          fiscalYear,
          period,
          header: {
            originalCostPaise: d.originalCostPaise,
            assetCoaAccountId: cat.assetCoaAccountId,
            creditCategory: d.creditCategory,
          },
          lines: [],
        }, request.user.id);
      }
      return asset;
    });

    return reply.code(201).send(created);
  });

  // ── Depreciation Run ───────────────────────────────────────────────────────
  app.get('/depreciation-schedules', { preHandler: [...baseAuth, authorize('accounting.depreciation.view')] }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: depreciationSchedules.id,
        assetId: depreciationSchedules.assetId,
        assetCode: fixedAssets.assetCode,
        assetName: fixedAssets.name,
        periodStart: depreciationSchedules.periodStart,
        periodEnd: depreciationSchedules.periodEnd,
        fiscalYear: depreciationSchedules.fiscalYear,
        depreciationAmountPaise: depreciationSchedules.depreciationAmountPaise,
        bookValueAfterPaise: depreciationSchedules.bookValueAfterPaise,
        status: depreciationSchedules.status,
        journalEntryId: depreciationSchedules.journalEntryId,
        postedAt: depreciationSchedules.postedAt,
      })
      .from(depreciationSchedules)
      .innerJoin(fixedAssets, eq(depreciationSchedules.assetId, fixedAssets.id))
      .where(eq(fixedAssets.companyId, companyId))
      .orderBy(desc(depreciationSchedules.periodStart), asc(fixedAssets.assetCode));
    return { data: rows };
  });

  app.post('/depreciation/run', { preHandler: [...baseAuth, authorize('accounting.depreciation.run')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = depnRunSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid depreciation run payload', issues: parsed.error.issues });
    const { periodStart, periodEnd, assetId } = parsed.data;
    const postingDate = new Date(`${periodEnd}T00:00:00`);
    const { fiscalYear } = fiscalPeriod(postingDate);

    const posted = await db.transaction(async (tx) => {
      const conds = [eq(fixedAssets.companyId, companyId), eq(fixedAssets.status, 'active')];
      if (assetId) conds.push(eq(fixedAssets.id, assetId));

      const targetAssets = await tx
        .select({ asset: fixedAssets, cat: assetCategories })
        .from(fixedAssets)
        .innerJoin(assetCategories, eq(fixedAssets.categoryId, assetCategories.id))
        .where(and(...conds));

      const results: any[] = [];
      for (const { asset, cat } of targetAssets) {
        // Skip if already posted for this exact period
        const [existing] = await tx
          .select({ id: depreciationSchedules.id })
          .from(depreciationSchedules)
          .where(and(
            eq(depreciationSchedules.assetId, asset.id),
            eq(depreciationSchedules.periodStart, periodStart),
            eq(depreciationSchedules.periodEnd, periodEnd),
            eq(depreciationSchedules.status, 'posted')
          ))
          .limit(1);
        if (existing) continue;

        const depnPaise = computeMonthlyDepreciationPaise(asset);
        if (depnPaise <= 0) continue;

        const { fiscalYear: fy, period } = fiscalPeriod(postingDate);
        const jeId = await app.postingEngine.post(tx, {
          companyId,
          plantId: asset.plantId ?? undefined,
          documentType: 'fixed_asset.depreciation',
          documentId: asset.id,
          documentNumber: `DEP-${asset.assetCode}-${periodEnd.slice(0, 7)}`,
          postingDate,
          fiscalYear: fy,
          period,
          header: {
            depreciationAmountPaise: depnPaise,
            depnExpenseCoaAccountId: cat.depnExpenseCoaAccountId,
            accumDepnCoaAccountId: cat.accumDepnCoaAccountId,
          },
          lines: [],
        }, request.user.id);

        const newAccum = Number(asset.accumulatedDepreciationPaise) + depnPaise;
        const newBook = Number(asset.originalCostPaise) - newAccum;

        const [sched] = await tx.insert(depreciationSchedules).values({
          assetId: asset.id,
          periodStart,
          periodEnd,
          fiscalYear,
          depreciationAmountPaise: depnPaise,
          bookValueAfterPaise: newBook,
          status: 'posted',
          journalEntryId: jeId,
          postedAt: new Date(),
          postedBy: request.user.id,
        }).returning();

        await tx.update(fixedAssets).set({
          accumulatedDepreciationPaise: newAccum,
          currentBookValuePaise: newBook,
          lastDepreciationDate: periodEnd,
          updatedBy: request.user.id,
          updatedAt: new Date(),
        }).where(eq(fixedAssets.id, asset.id));

        results.push(sched);
      }
      return results;
    });

    return reply.code(201).send({ count: posted.length, data: posted });
  });

  // ── Disposal / Write-off ───────────────────────────────────────────────────
  app.post('/assets/:id/dispose', { preHandler: [...baseAuth, authorize('accounting.asset.dispose')] }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = disposeSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid disposal payload', issues: parsed.error.issues });
    const d = parsed.data;
    const proceeds = d.writeOff ? 0 : d.disposalAmountPaise;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ asset: fixedAssets, cat: assetCategories })
        .from(fixedAssets)
        .innerJoin(assetCategories, eq(fixedAssets.categoryId, assetCategories.id))
        .where(and(eq(fixedAssets.id, id), eq(fixedAssets.companyId, companyId)))
        .limit(1);
      if (!row) return null;
      if (row.asset.status !== 'active') {
        throw Object.assign(new Error(`Asset is already '${row.asset.status}'`), { statusCode: 409 });
      }

      const [lossAcc] = await tx.select({ id: chartOfAccounts.id }).from(chartOfAccounts)
        .where(and(eq(chartOfAccounts.companyId, companyId), eq(chartOfAccounts.code, '4500'))).limit(1);
      const [gainAcc] = await tx.select({ id: chartOfAccounts.id }).from(chartOfAccounts)
        .where(and(eq(chartOfAccounts.companyId, companyId), eq(chartOfAccounts.code, '3040'))).limit(1);

      const postingDate = new Date(`${d.disposalDate}T00:00:00`);
      const { fiscalYear, period } = fiscalPeriod(postingDate);

      const jeId = await app.postingEngine.post(tx, {
        companyId,
        plantId: row.asset.plantId ?? undefined,
        documentType: 'fixed_asset.disposal',
        documentId: row.asset.id,
        documentNumber: `DISP-${row.asset.assetCode}`,
        postingDate,
        fiscalYear,
        period,
        header: {
          originalCostPaise: Number(row.asset.originalCostPaise),
          accumulatedDepreciationPaise: Number(row.asset.accumulatedDepreciationPaise),
          disposalAmountPaise: proceeds,
          assetCoaAccountId: row.cat.assetCoaAccountId,
          accumDepnCoaAccountId: row.cat.accumDepnCoaAccountId,
          lossAccountId: lossAcc?.id,
          gainAccountId: gainAcc?.id,
        },
        lines: [],
      }, request.user.id);

      const [res] = await tx.update(fixedAssets).set({
        status: d.writeOff ? 'written_off' : 'disposed',
        disposalDate: d.disposalDate,
        disposalAmountPaise: proceeds,
        disposalJournalEntryId: jeId,
        disposalReason: d.disposalReason ?? null,
        currentBookValuePaise: 0,
        updatedBy: request.user.id,
        updatedAt: new Date(),
      }).where(eq(fixedAssets.id, id)).returning();

      return res;
    });

    if (!updated) return reply.code(404).send({ error: 'Fixed asset not found' });
    return reply.send(updated);
  });
}
