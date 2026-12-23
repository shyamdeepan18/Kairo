import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { and, asc, desc, eq, gt, ilike, inArray, or, sql } from 'drizzle-orm';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { z } from 'zod';
import {
  db,
  companies,
  items,
  suppliers,
  customers,
  purchaseOrders,
  purchaseOrderLines,
  purchaseInvoices,
  purchasePayments,
  salesOrders,
  salesOrderLines,
  deliveryNotes,
  deliveryNoteLines,
  salesInvoices,
  salesInvoiceLines,
  salesReceipts,
  journalEntries,
  journalEntryLines,
  portalUsers,
  portalSessions,
  portalAsns,
  portalAsnLines,
  portalInvoiceSubmissions,
  portalPaymentClaims,
} from '@erp/db';
import { config } from '../config.js';
import { resolveTenantContext, tenant } from '../middleware/tenant-context.js';
import { authorize } from '../middleware/authorize.js';

const PORTAL_COOKIE = 'portal_refresh_token';
const PORTAL_COOKIE_PATH = '/api/portal/auth';

// ── Schemas ──────────────────────────────────────────────────────────────────

const portalLoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  companyId: z.string().uuid().optional(),
});

const createPortalUserSchema = z.object({
  partyType: z.enum(['supplier', 'customer']),
  partyId: z.string().uuid(),
  email: z.string().email(),
  fullName: z.string().min(2).max(255),
  phone: z.string().max(30).optional().nullable(),
  password: z.string().min(6).max(128),
});

const updatePortalUserSchema = z.object({
  fullName: z.string().min(2).max(255).optional(),
  phone: z.string().max(30).optional().nullable(),
  isActive: z.boolean().optional(),
  password: z.string().min(6).max(128).optional(),
});

const createAsnSchema = z.object({
  poId: z.string().uuid(),
  dispatchDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  expectedArrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  transporterName: z.string().max(255).optional().nullable(),
  vehicleNo: z.string().max(30).optional().nullable(),
  lrNumber: z.string().max(60).optional().nullable(),
  invoiceRefNo: z.string().max(60).optional().nullable(),
  invoiceRefDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  remarks: z.string().max(1000).optional().nullable(),
  lines: z.array(z.object({
    poLineId: z.string().uuid(),
    shippedQty: z.number().positive(),
    batchNumber: z.string().max(100).optional().nullable(),
    expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
  })).min(1),
});

const createInvoiceSubmissionSchema = z.object({
  poId: z.string().uuid().optional().nullable(),
  supplierInvoiceNumber: z.string().min(1).max(60),
  supplierInvoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  invoiceAmountPaise: z.number().int().positive(),
  supplierIrn: z.string().max(64).optional().nullable(),
  attachmentUrl: z.string().url().max(500).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
});

const createPaymentClaimSchema = z.object({
  salesInvoiceId: z.string().uuid().optional().nullable(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountPaise: z.number().int().positive(),
  paymentMode: z.enum(['bank_transfer', 'upi', 'neft', 'rtgs', 'cheque', 'other']).default('bank_transfer'),
  utrReference: z.string().min(3).max(100),
  notes: z.string().max(1000).optional().nullable(),
});

const reviewSchema = z.object({
  status: z.string().min(1),
  reviewRemarks: z.string().max(1000).optional().nullable(),
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function requireParty(type: 'supplier' | 'customer') {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.portalUser || request.portalUser.partyType !== type) {
      return reply.code(403).send({ error: `${type === 'supplier' ? 'Supplier' : 'Customer'} portal access required` });
    }
  };
}

function setPortalCookie(reply: FastifyReply, token: string, expiresAt: Date) {
  reply.setCookie(PORTAL_COOKIE, token, {
    httpOnly: true,
    secure: config.isProd,
    sameSite: 'lax',
    path: PORTAL_COOKIE_PATH,
    expires: expiresAt,
  });
}

function clearPortalCookie(reply: FastifyReply) {
  reply.clearCookie(PORTAL_COOKIE, { path: PORTAL_COOKIE_PATH });
}

async function computePartyLedger(companyId: string, partyId: string, partyType: 'supplier' | 'customer') {
  const glEntries = await db
    .select({
      id: journalEntryLines.id,
      date: journalEntries.postingDate,
      ref: sql<string>`COALESCE(${journalEntries.documentNumber}, ${journalEntries.entryNumber}, 'JV')`,
      type: sql<string>`COALESCE(${journalEntries.documentType}, 'JOURNAL_ENTRY')`,
      desc: sql<string>`COALESCE(${journalEntryLines.narration}, ${journalEntries.narration}, 'Ledger Entry')`,
      drPaise: journalEntryLines.debitAmountPaise,
      crPaise: journalEntryLines.creditAmountPaise,
      status: journalEntries.status,
    })
    .from(journalEntryLines)
    .innerJoin(journalEntries, eq(journalEntryLines.journalEntryId, journalEntries.id))
    .where(
      and(
        eq(journalEntries.companyId, companyId),
        eq(journalEntryLines.partyId, partyId),
        eq(journalEntries.status, 'posted')
      )
    )
    .orderBy(asc(journalEntries.postingDate), asc(journalEntries.createdAt));

  const isAp = partyType === 'supplier';
  let rows: Array<{
    id: string;
    date: string;
    ref: string;
    type: string;
    desc: string;
    debitPaise: number;
    creditPaise: number;
    balancePaise: number;
    status: string;
  }> = [];

  if (glEntries.length > 0) {
    let running = 0;
    rows = glEntries.map((e) => {
      const dr = Number(e.drPaise || 0);
      const cr = Number(e.crPaise || 0);
      running += isAp ? (cr - dr) : (dr - cr);
      return {
        id: e.id,
        date: e.date,
        ref: e.ref,
        type: e.type,
        desc: e.desc,
        debitPaise: dr,
        creditPaise: cr,
        balancePaise: running,
        status: String(e.status).toUpperCase(),
      };
    });
  } else {
    const raw: Array<{ id: string; date: string; ref: string; type: string; desc: string; dr: number; cr: number; status: string }> = [];
    if (partyType === 'supplier') {
      const invs = await db
        .select({
          id: purchaseInvoices.id,
          date: purchaseInvoices.postingDate,
          ref: purchaseInvoices.documentNumber,
          invNo: purchaseInvoices.supplierInvoiceNumber,
          total: purchaseInvoices.totalAmountPaise,
          status: purchaseInvoices.status,
        })
        .from(purchaseInvoices)
        .where(and(eq(purchaseInvoices.companyId, companyId), eq(purchaseInvoices.supplierId, partyId), eq(purchaseInvoices.status, 'approved')));
      for (const inv of invs) {
        raw.push({ id: inv.id, date: inv.date, ref: inv.ref, type: 'PURCHASE_INVOICE', desc: `Bill #${inv.invNo}`, dr: 0, cr: Number(inv.total || 0), status: 'POSTED' });
      }
      const pays = await db
        .select({
          id: purchasePayments.id,
          date: purchasePayments.postingDate,
          ref: purchasePayments.documentNumber,
          mode: purchasePayments.paymentMode,
          amount: purchasePayments.paidAmountPaise,
        })
        .from(purchasePayments)
        .where(and(eq(purchasePayments.companyId, companyId), eq(purchasePayments.supplierId, partyId), eq(purchasePayments.status, 'approved')));
      for (const p of pays) {
        raw.push({ id: p.id, date: p.date, ref: p.ref, type: 'PAYMENT', desc: `Payment (${p.mode})`, dr: Number(p.amount || 0), cr: 0, status: 'POSTED' });
      }
    } else {
      const invs = await db
        .select({
          id: salesInvoices.id,
          date: salesInvoices.postingDate,
          ref: salesInvoices.documentNumber,
          remarks: salesInvoices.remarks,
          total: salesInvoices.totalAmountPaise,
        })
        .from(salesInvoices)
        .where(and(eq(salesInvoices.companyId, companyId), eq(salesInvoices.customerId, partyId), eq(salesInvoices.status, 'approved')));
      for (const inv of invs) {
        raw.push({ id: inv.id, date: inv.date, ref: inv.ref, type: 'SALES_INVOICE', desc: inv.remarks || 'Sales Invoice', dr: Number(inv.total || 0), cr: 0, status: 'POSTED' });
      }
      const recs = await db
        .select({
          id: salesReceipts.id,
          date: salesReceipts.postingDate,
          ref: salesReceipts.documentNumber,
          mode: salesReceipts.receiptMode,
          amount: salesReceipts.receivedAmountPaise,
        })
        .from(salesReceipts)
        .where(and(eq(salesReceipts.companyId, companyId), eq(salesReceipts.customerId, partyId), eq(salesReceipts.status, 'approved')));
      for (const r of recs) {
        raw.push({ id: r.id, date: r.date, ref: r.ref, type: 'RECEIPT', desc: `Receipt (${r.mode})`, dr: 0, cr: Number(r.amount || 0), status: 'POSTED' });
      }
    }
    raw.sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    rows = raw.map((e) => {
      running += isAp ? (e.cr - e.dr) : (e.dr - e.cr);
      return {
        id: e.id,
        date: e.date,
        ref: e.ref,
        type: e.type,
        desc: e.desc,
        debitPaise: e.dr,
        creditPaise: e.cr,
        balancePaise: running,
        status: e.status,
      };
    });
  }

  const totalDebitPaise = rows.reduce((s, r) => s + r.debitPaise, 0);
  const totalCreditPaise = rows.reduce((s, r) => s + r.creditPaise, 0);
  const closingBalancePaise = rows.length > 0 ? rows[rows.length - 1].balancePaise : 0;

  return { rows, totalDebitPaise, totalCreditPaise, closingBalancePaise };
}

async function signPortalSession(app: FastifyInstance, user: {
  id: string;
  companyId: string;
  partyType: 'supplier' | 'customer';
  partyId: string;
  email: string;
  fullName: string;
}, req: FastifyRequest, reply: FastifyReply) {
  const refreshToken = randomBytes(64).toString('hex');
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + config.jwt.refreshExpiresDays);

  const [session] = await db
    .insert(portalSessions)
    .values({
      portalUserId: user.id,
      refreshToken,
      userAgent: req.headers['user-agent'] ?? null,
      ipAddress: req.ip ?? null,
      expiresAt,
    })
    .returning({ id: portalSessions.id });

  const accessToken = app.jwt.sign({
    sub: user.id,
    sessionId: session.id,
    email: user.email,
    fullName: user.fullName,
    isSystemAdmin: false,
    scope: 'portal',
    companyId: user.companyId,
    partyType: user.partyType,
    partyId: user.partyId,
  });

  setPortalCookie(reply, refreshToken, expiresAt);
  return accessToken;
}

async function buildPortalProfile(pu: {
  id: string;
  companyId: string;
  partyType: 'supplier' | 'customer';
  partyId: string;
  email: string;
  fullName: string;
}) {
  const [company] = await db
    .select({
      id: companies.id,
      name: companies.name,
      legalName: companies.legalName,
      gstin: companies.gstin,
      address: companies.address,
      city: companies.city,
      state: companies.state,
      phone: companies.phone,
      email: companies.email,
    })
    .from(companies)
    .where(eq(companies.id, pu.companyId))
    .limit(1);

  let party: { id: string; code: string; name: string; gstin: string | null; email: string | null; phone: string | null; creditLimitPaise: number; paymentTermsDays: number } | null = null;
  if (pu.partyType === 'supplier') {
    const [s] = await db
      .select({
        id: suppliers.id,
        code: suppliers.supplierCode,
        name: suppliers.name,
        gstin: suppliers.gstin,
        email: suppliers.email,
        phone: suppliers.phone,
        creditLimitPaise: suppliers.creditLimitPaise,
        paymentTermsDays: suppliers.paymentTermsDays,
      })
      .from(suppliers)
      .where(and(eq(suppliers.id, pu.partyId), eq(suppliers.companyId, pu.companyId)))
      .limit(1);
    if (s) party = { ...s, creditLimitPaise: Number(s.creditLimitPaise || 0) };
  } else {
    const [c] = await db
      .select({
        id: customers.id,
        code: customers.customerCode,
        name: customers.name,
        gstin: customers.gstin,
        email: customers.email,
        phone: customers.phone,
        creditLimitPaise: customers.creditLimitPaise,
        paymentTermsDays: customers.paymentTermsDays,
      })
      .from(customers)
      .where(and(eq(customers.id, pu.partyId), eq(customers.companyId, pu.companyId)))
      .limit(1);
    if (c) party = { ...c, creditLimitPaise: Number(c.creditLimitPaise || 0) };
  }

  return { user: pu, company: company ?? null, party };
}

// ── Route Plugin ─────────────────────────────────────────────────────────────

export default async function portalRoutes(app: FastifyInstance) {
  // ══════════════════════════════════════════════════════════════════════════
  // 1. PORTAL AUTH (isolated from internal ERP /api/auth)
  // ══════════════════════════════════════════════════════════════════════════

  app.post('/auth/login', async (request, reply) => {
    const parsed = portalLoginSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid input', issues: parsed.error.issues });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const { password, companyId } = parsed.data;

    const candidates = await db
      .select({
        id: portalUsers.id,
        companyId: portalUsers.companyId,
        companyName: companies.name,
        partyType: portalUsers.partyType,
        partyId: portalUsers.partyId,
        email: portalUsers.email,
        passwordHash: portalUsers.passwordHash,
        fullName: portalUsers.fullName,
        isActive: portalUsers.isActive,
      })
      .from(portalUsers)
      .innerJoin(companies, eq(portalUsers.companyId, companies.id))
      .where(
        companyId
          ? and(eq(sql`LOWER(${portalUsers.email})`, email), eq(portalUsers.companyId, companyId))
          : eq(sql`LOWER(${portalUsers.email})`, email)
      );

    if (candidates.length === 0) {
      await argon2.verify('$argon2id$v=19$m=65536,t=3,p=4$placeholder', password).catch(() => {});
      return reply.code(401).send({ error: 'Invalid email or password' });
    }

    // Verify password against matching candidate(s)
    const matched: typeof candidates = [];
    for (const c of candidates) {
      if (!c.isActive) continue;
      const ok = await argon2.verify(c.passwordHash, password).catch(() => false);
      if (ok) matched.push(c);
    }

    if (matched.length === 0) {
      return reply.code(401).send({ error: 'Invalid email or password' });
    }

    if (matched.length > 1 && !companyId) {
      return reply.code(409).send({
        error: 'company_selection_required',
        companies: matched.map((m) => ({
          id: m.companyId,
          name: m.companyName,
          partyType: m.partyType,
        })),
      });
    }

    const account = matched[0];
    await db
      .update(portalUsers)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(portalUsers.id, account.id));

    const pu = {
      id: account.id,
      companyId: account.companyId,
      partyType: account.partyType as 'supplier' | 'customer',
      partyId: account.partyId,
      email: account.email,
      fullName: account.fullName,
    };
    const accessToken = await signPortalSession(app, pu, request, reply);
    const profile = await buildPortalProfile(pu);
    return reply.send({ accessToken, ...profile });
  });

  app.post('/auth/refresh', async (request, reply) => {
    const token = request.cookies?.[PORTAL_COOKIE];
    if (!token) return reply.code(401).send({ error: 'Missing portal session cookie' });

    const [sess] = await db
      .select({
        sessionId: portalSessions.id,
        portalUserId: portalSessions.portalUserId,
        expiresAt: portalSessions.expiresAt,
      })
      .from(portalSessions)
      .where(and(eq(portalSessions.refreshToken, token), gt(portalSessions.expiresAt, new Date())))
      .limit(1);

    if (!sess) {
      clearPortalCookie(reply);
      return reply.code(401).send({ error: 'Portal session expired' });
    }

    const [account] = await db
      .select()
      .from(portalUsers)
      .where(and(eq(portalUsers.id, sess.portalUserId), eq(portalUsers.isActive, true)))
      .limit(1);

    if (!account) {
      await db.delete(portalSessions).where(eq(portalSessions.id, sess.sessionId));
      clearPortalCookie(reply);
      return reply.code(401).send({ error: 'Portal account disabled' });
    }

    // Rotate refresh token
    const newRefresh = randomBytes(64).toString('hex');
    const newExpiry = new Date();
    newExpiry.setDate(newExpiry.getDate() + config.jwt.refreshExpiresDays);
    await db
      .update(portalSessions)
      .set({ refreshToken: newRefresh, expiresAt: newExpiry })
      .where(eq(portalSessions.id, sess.sessionId));

    const pu = {
      id: account.id,
      companyId: account.companyId,
      partyType: account.partyType as 'supplier' | 'customer',
      partyId: account.partyId,
      email: account.email,
      fullName: account.fullName,
    };

    const accessToken = app.jwt.sign({
      sub: pu.id,
      sessionId: sess.sessionId,
      email: pu.email,
      fullName: pu.fullName,
      isSystemAdmin: false,
      scope: 'portal',
      companyId: pu.companyId,
      partyType: pu.partyType,
      partyId: pu.partyId,
    });
    setPortalCookie(reply, newRefresh, newExpiry);
    const profile = await buildPortalProfile(pu);
    return reply.send({ accessToken, ...profile });
  });

  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies?.[PORTAL_COOKIE];
    if (token) {
      await db.delete(portalSessions).where(eq(portalSessions.refreshToken, token));
    }
    clearPortalCookie(reply);
    return reply.send({ ok: true });
  });

  app.get('/auth/me', { preHandler: [app.authenticatePortal] }, async (request, reply) => {
    const profile = await buildPortalProfile(request.portalUser!);
    return reply.send(profile);
  });

  // ══════════════════════════════════════════════════════════════════════════
  // 2. SUPPLIER SELF-SERVICE (strictly scoped to companyId + supplierId)
  // ══════════════════════════════════════════════════════════════════════════

  const supAuth = [app.authenticatePortal, requireParty('supplier')];

  app.get('/supplier/dashboard', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;

    const [poAgg] = await db
      .select({
        openCount: sql<number>`count(*) filter (where ${purchaseOrders.status} = 'approved' and ${purchaseOrders.receiptStatus} != 'fully_received')::int`,
        totalCount: sql<number>`count(*)::int`,
        openValuePaise: sql<number>`coalesce(sum(${purchaseOrders.totalAmountPaise}) filter (where ${purchaseOrders.status} = 'approved' and ${purchaseOrders.receiptStatus} != 'fully_received'), 0)::bigint`,
      })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.supplierId, partyId), inArray(purchaseOrders.status, ['approved', 'closed'])));

    const [asnAgg] = await db
      .select({
        pendingCount: sql<number>`count(*) filter (where ${portalAsns.status} in ('submitted', 'acknowledged'))::int`,
      })
      .from(portalAsns)
      .where(and(eq(portalAsns.companyId, companyId), eq(portalAsns.supplierId, partyId)));

    const [invAgg] = await db
      .select({
        billedPaise: sql<number>`coalesce(sum(${purchaseInvoices.totalAmountPaise}), 0)::bigint`,
        paidPaise: sql<number>`coalesce(sum(${purchaseInvoices.paidAmountPaise}), 0)::bigint`,
        unpaidCount: sql<number>`count(*) filter (where ${purchaseInvoices.paymentStatus} != 'paid')::int`,
      })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.companyId, companyId), eq(purchaseInvoices.supplierId, partyId), eq(purchaseInvoices.status, 'approved')));

    const billed = Number(invAgg?.billedPaise || 0);
    const paid = Number(invAgg?.paidPaise || 0);

    return {
      openPoCount: Number(poAgg?.openCount || 0),
      totalPoCount: Number(poAgg?.totalCount || 0),
      openPoValuePaise: Number(poAgg?.openValuePaise || 0),
      pendingAsnCount: Number(asnAgg?.pendingCount || 0),
      totalBilledPaise: billed,
      totalPaidPaise: paid,
      outstandingPaise: Math.max(0, billed - paid),
      unpaidInvoiceCount: Number(invAgg?.unpaidCount || 0),
    };
  });

  app.get('/supplier/purchase-orders', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: purchaseOrders.id,
        documentNumber: purchaseOrders.documentNumber,
        postingDate: purchaseOrders.postingDate,
        expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
        paymentTermsDays: purchaseOrders.paymentTermsDays,
        supplierRef: purchaseOrders.supplierRef,
        receiptStatus: purchaseOrders.receiptStatus,
        billingStatus: purchaseOrders.billingStatus,
        status: purchaseOrders.status,
        netAmountPaise: purchaseOrders.netAmountPaise,
        taxAmountPaise: purchaseOrders.taxAmountPaise,
        totalAmountPaise: purchaseOrders.totalAmountPaise,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.companyId, companyId),
          eq(purchaseOrders.supplierId, partyId),
          inArray(purchaseOrders.status, ['approved', 'closed'])
        )
      )
      .orderBy(desc(purchaseOrders.postingDate), desc(purchaseOrders.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/supplier/purchase-orders/:id', { preHandler: supAuth }, async (request, reply) => {
    const { companyId, partyId } = request.portalUser!;
    const { id } = request.params as { id: string };
    const [po] = await db
      .select({
        id: purchaseOrders.id,
        documentNumber: purchaseOrders.documentNumber,
        postingDate: purchaseOrders.postingDate,
        expectedDeliveryDate: purchaseOrders.expectedDeliveryDate,
        paymentTermsDays: purchaseOrders.paymentTermsDays,
        receiptStatus: purchaseOrders.receiptStatus,
        billingStatus: purchaseOrders.billingStatus,
        status: purchaseOrders.status,
        deliveryAddress: purchaseOrders.deliveryAddress,
        netAmountPaise: purchaseOrders.netAmountPaise,
        taxAmountPaise: purchaseOrders.taxAmountPaise,
        totalAmountPaise: purchaseOrders.totalAmountPaise,
        remarks: purchaseOrders.remarks,
      })
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.id, id),
          eq(purchaseOrders.companyId, companyId),
          eq(purchaseOrders.supplierId, partyId),
          inArray(purchaseOrders.status, ['approved', 'closed'])
        )
      )
      .limit(1);

    if (!po) return reply.code(404).send({ error: 'Purchase order not found' });

    const lines = await db
      .select({
        id: purchaseOrderLines.id,
        lineNumber: purchaseOrderLines.lineNumber,
        itemId: purchaseOrderLines.itemId,
        itemCode: items.itemCode,
        itemName: items.itemName,
        description: purchaseOrderLines.description,
        quantity: purchaseOrderLines.quantity,
        receivedQty: purchaseOrderLines.receivedQty,
        billedQty: purchaseOrderLines.billedQty,
        uom: purchaseOrderLines.uom,
        ratePaise: purchaseOrderLines.ratePaise,
        taxAmountPaise: purchaseOrderLines.taxAmountPaise,
        totalAmountPaise: purchaseOrderLines.totalAmountPaise,
      })
      .from(purchaseOrderLines)
      .innerJoin(items, eq(purchaseOrderLines.itemId, items.id))
      .where(eq(purchaseOrderLines.poId, po.id))
      .orderBy(asc(purchaseOrderLines.lineNumber));

    return { ...po, lines };
  });

  app.get('/supplier/asns', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: portalAsns.id,
        asnNumber: portalAsns.asnNumber,
        poId: portalAsns.poId,
        poNumber: purchaseOrders.documentNumber,
        dispatchDate: portalAsns.dispatchDate,
        expectedArrivalDate: portalAsns.expectedArrivalDate,
        transporterName: portalAsns.transporterName,
        vehicleNo: portalAsns.vehicleNo,
        lrNumber: portalAsns.lrNumber,
        invoiceRefNo: portalAsns.invoiceRefNo,
        status: portalAsns.status,
        reviewRemarks: portalAsns.reviewRemarks,
        createdAt: portalAsns.createdAt,
      })
      .from(portalAsns)
      .innerJoin(purchaseOrders, eq(portalAsns.poId, purchaseOrders.id))
      .where(and(eq(portalAsns.companyId, companyId), eq(portalAsns.supplierId, partyId)))
      .orderBy(desc(portalAsns.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/supplier/asns', { preHandler: supAuth }, async (request, reply) => {
    const { id: portalUserId, companyId, partyId } = request.portalUser!;
    const parsed = createAsnSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid ASN data', issues: parsed.error.issues });
    }
    const d = parsed.data;

    // Validate PO belongs to this supplier and is approved
    const [po] = await db
      .select({ id: purchaseOrders.id, status: purchaseOrders.status, documentNumber: purchaseOrders.documentNumber })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.id, d.poId), eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.supplierId, partyId)))
      .limit(1);

    if (!po || po.status !== 'approved') {
      return reply.code(400).send({ error: 'ASN can only be submitted against an approved Purchase Order belonging to your account' });
    }

    const poLines = await db
      .select()
      .from(purchaseOrderLines)
      .where(eq(purchaseOrderLines.poId, po.id));
    const poLineMap = new Map(poLines.map((l) => [l.id, l]));

    for (const l of d.lines) {
      const target = poLineMap.get(l.poLineId);
      if (!target) {
        return reply.code(400).send({ error: 'Invalid PO line referenced in ASN' });
      }
      const remaining = Number(target.quantity) - Number(target.receivedQty || 0);
      if (l.shippedQty > remaining + 0.0001) {
        return reply.code(400).send({
          error: `Shipped quantity (${l.shippedQty}) exceeds remaining open quantity (${remaining}) on line ${target.lineNumber}`,
        });
      }
    }

    const asnNumber = `ASN-${new Date().toISOString().slice(0, 7).replace('-', '')}-${randomBytes(2).toString('hex').toUpperCase()}`;

    const created = await db.transaction(async (tx) => {
      const [header] = await tx
        .insert(portalAsns)
        .values({
          companyId,
          supplierId: partyId,
          poId: po.id,
          asnNumber,
          dispatchDate: d.dispatchDate,
          expectedArrivalDate: d.expectedArrivalDate ?? null,
          transporterName: d.transporterName ?? null,
          vehicleNo: d.vehicleNo ?? null,
          lrNumber: d.lrNumber ?? null,
          invoiceRefNo: d.invoiceRefNo ?? null,
          invoiceRefDate: d.invoiceRefDate ?? null,
          remarks: d.remarks ?? null,
          status: 'submitted',
          createdByPortalUserId: portalUserId,
        })
        .returning();

      await tx.insert(portalAsnLines).values(
        d.lines.map((l) => {
          const target = poLineMap.get(l.poLineId)!;
          return {
            asnId: header.id,
            poLineId: target.id,
            itemId: target.itemId,
            shippedQty: l.shippedQty.toString(),
            uom: target.uom,
            batchNumber: l.batchNumber ?? null,
            expiryDate: l.expiryDate ?? null,
          };
        })
      );

      return header;
    });

    return reply.code(201).send(created);
  });

  app.get('/supplier/invoices', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: purchaseInvoices.id,
        documentNumber: purchaseInvoices.documentNumber,
        supplierInvoiceNumber: purchaseInvoices.supplierInvoiceNumber,
        supplierInvoiceDate: purchaseInvoices.supplierInvoiceDate,
        postingDate: purchaseInvoices.postingDate,
        dueDate: purchaseInvoices.dueDate,
        totalAmountPaise: purchaseInvoices.totalAmountPaise,
        paidAmountPaise: purchaseInvoices.paidAmountPaise,
        tdsAmountPaise: purchaseInvoices.tdsAmountPaise,
        paymentStatus: purchaseInvoices.paymentStatus,
        status: purchaseInvoices.status,
      })
      .from(purchaseInvoices)
      .where(and(eq(purchaseInvoices.companyId, companyId), eq(purchaseInvoices.supplierId, partyId), eq(purchaseInvoices.status, 'approved')))
      .orderBy(desc(purchaseInvoices.postingDate), desc(purchaseInvoices.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/supplier/invoice-submissions', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: portalInvoiceSubmissions.id,
        poId: portalInvoiceSubmissions.poId,
        poNumber: purchaseOrders.documentNumber,
        supplierInvoiceNumber: portalInvoiceSubmissions.supplierInvoiceNumber,
        supplierInvoiceDate: portalInvoiceSubmissions.supplierInvoiceDate,
        invoiceAmountPaise: portalInvoiceSubmissions.invoiceAmountPaise,
        supplierIrn: portalInvoiceSubmissions.supplierIrn,
        attachmentUrl: portalInvoiceSubmissions.attachmentUrl,
        notes: portalInvoiceSubmissions.notes,
        status: portalInvoiceSubmissions.status,
        reviewRemarks: portalInvoiceSubmissions.reviewRemarks,
        createdAt: portalInvoiceSubmissions.createdAt,
      })
      .from(portalInvoiceSubmissions)
      .leftJoin(purchaseOrders, eq(portalInvoiceSubmissions.poId, purchaseOrders.id))
      .where(and(eq(portalInvoiceSubmissions.companyId, companyId), eq(portalInvoiceSubmissions.supplierId, partyId)))
      .orderBy(desc(portalInvoiceSubmissions.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/supplier/invoice-submissions', { preHandler: supAuth }, async (request, reply) => {
    const { id: portalUserId, companyId, partyId } = request.portalUser!;
    const parsed = createInvoiceSubmissionSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid invoice submission', issues: parsed.error.issues });
    }
    const d = parsed.data;

    if (d.poId) {
      const [po] = await db
        .select({ id: purchaseOrders.id })
        .from(purchaseOrders)
        .where(and(eq(purchaseOrders.id, d.poId), eq(purchaseOrders.companyId, companyId), eq(purchaseOrders.supplierId, partyId)))
        .limit(1);
      if (!po) return reply.code(400).send({ error: 'Referenced PO does not belong to your account' });
    }

    const [created] = await db
      .insert(portalInvoiceSubmissions)
      .values({
        companyId,
        supplierId: partyId,
        poId: d.poId ?? null,
        supplierInvoiceNumber: d.supplierInvoiceNumber,
        supplierInvoiceDate: d.supplierInvoiceDate,
        invoiceAmountPaise: d.invoiceAmountPaise,
        supplierIrn: d.supplierIrn ?? null,
        attachmentUrl: d.attachmentUrl ?? null,
        notes: d.notes ?? null,
        status: 'pending_review',
        createdByPortalUserId: portalUserId,
      })
      .returning();

    return reply.code(201).send(created);
  });

  app.get('/supplier/payments', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: purchasePayments.id,
        documentNumber: purchasePayments.documentNumber,
        postingDate: purchasePayments.postingDate,
        paymentMode: purchasePayments.paymentMode,
        instrumentNo: purchasePayments.instrumentNo,
        instrumentDate: purchasePayments.instrumentDate,
        bankReference: purchasePayments.bankReference,
        paidAmountPaise: purchasePayments.paidAmountPaise,
        tdsAmountPaise: purchasePayments.tdsAmountPaise,
        status: purchasePayments.status,
      })
      .from(purchasePayments)
      .where(and(eq(purchasePayments.companyId, companyId), eq(purchasePayments.supplierId, partyId), eq(purchasePayments.status, 'approved')))
      .orderBy(desc(purchasePayments.postingDate), desc(purchasePayments.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/supplier/statement', { preHandler: supAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    return computePartyLedger(companyId, partyId, 'supplier');
  });

  // ══════════════════════════════════════════════════════════════════════════
  // 3. CUSTOMER SELF-SERVICE (strictly scoped to companyId + customerId)
  //    NEVER exposes cogsRatePaise, cogsAmountPaise, or internal WAC/margins.
  // ══════════════════════════════════════════════════════════════════════════

  const custAuth = [app.authenticatePortal, requireParty('customer')];

  app.get('/customer/dashboard', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;

    const [soAgg] = await db
      .select({
        openCount: sql<number>`count(*) filter (where ${salesOrders.status} = 'approved' and ${salesOrders.deliveryStatus} != 'fully_delivered')::int`,
        totalCount: sql<number>`count(*)::int`,
      })
      .from(salesOrders)
      .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.customerId, partyId), inArray(salesOrders.status, ['approved', 'closed'])));

    const [dnAgg] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(deliveryNotes)
      .where(and(eq(deliveryNotes.companyId, companyId), eq(deliveryNotes.customerId, partyId), eq(deliveryNotes.status, 'approved')));

    const [invAgg] = await db
      .select({
        invoicedPaise: sql<number>`coalesce(sum(${salesInvoices.totalAmountPaise}), 0)::bigint`,
        receivedPaise: sql<number>`coalesce(sum(${salesInvoices.receivedAmountPaise}), 0)::bigint`,
        unpaidCount: sql<number>`count(*) filter (where ${salesInvoices.paymentStatus} != 'paid')::int`,
      })
      .from(salesInvoices)
      .where(and(eq(salesInvoices.companyId, companyId), eq(salesInvoices.customerId, partyId), eq(salesInvoices.status, 'approved')));

    const [cust] = await db
      .select({ creditLimitPaise: customers.creditLimitPaise })
      .from(customers)
      .where(and(eq(customers.id, partyId), eq(customers.companyId, companyId)))
      .limit(1);

    const invoiced = Number(invAgg?.invoicedPaise || 0);
    const received = Number(invAgg?.receivedPaise || 0);

    return {
      openSoCount: Number(soAgg?.openCount || 0),
      totalSoCount: Number(soAgg?.totalCount || 0),
      dispatchCount: Number(dnAgg?.count || 0),
      totalInvoicedPaise: invoiced,
      totalReceivedPaise: received,
      outstandingPaise: Math.max(0, invoiced - received),
      unpaidInvoiceCount: Number(invAgg?.unpaidCount || 0),
      creditLimitPaise: Number(cust?.creditLimitPaise || 0),
    };
  });

  app.get('/customer/orders', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: salesOrders.id,
        documentNumber: salesOrders.documentNumber,
        postingDate: salesOrders.postingDate,
        expectedDeliveryDate: salesOrders.expectedDeliveryDate,
        customerPoNumber: salesOrders.customerPoNumber,
        deliveryStatus: salesOrders.deliveryStatus,
        billingStatus: salesOrders.billingStatus,
        status: salesOrders.status,
        netAmountPaise: salesOrders.netAmountPaise,
        taxAmountPaise: salesOrders.taxAmountPaise,
        totalAmountPaise: salesOrders.totalAmountPaise,
      })
      .from(salesOrders)
      .where(and(eq(salesOrders.companyId, companyId), eq(salesOrders.customerId, partyId), inArray(salesOrders.status, ['approved', 'closed'])))
      .orderBy(desc(salesOrders.postingDate), desc(salesOrders.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/customer/deliveries', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: deliveryNotes.id,
        documentNumber: deliveryNotes.documentNumber,
        postingDate: deliveryNotes.postingDate,
        soId: deliveryNotes.soId,
        soNumber: salesOrders.documentNumber,
        transporterName: deliveryNotes.transporterName,
        vehicleNo: deliveryNotes.vehicleNo,
        lrNumber: deliveryNotes.lrNumber,
        ewayBillNo: deliveryNotes.ewayBillNo,
        ewayBillDate: deliveryNotes.ewayBillDate,
        billingStatus: deliveryNotes.billingStatus,
        status: deliveryNotes.status,
        totalAmountPaise: deliveryNotes.totalAmountPaise,
      })
      .from(deliveryNotes)
      .leftJoin(salesOrders, eq(deliveryNotes.soId, salesOrders.id))
      .where(and(eq(deliveryNotes.companyId, companyId), eq(deliveryNotes.customerId, partyId), eq(deliveryNotes.status, 'approved')))
      .orderBy(desc(deliveryNotes.postingDate), desc(deliveryNotes.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/customer/deliveries/:id', { preHandler: custAuth }, async (request, reply) => {
    const { companyId, partyId } = request.portalUser!;
    const { id } = request.params as { id: string };
    const [dn] = await db
      .select({
        id: deliveryNotes.id,
        documentNumber: deliveryNotes.documentNumber,
        postingDate: deliveryNotes.postingDate,
        transporterName: deliveryNotes.transporterName,
        vehicleNo: deliveryNotes.vehicleNo,
        lrNumber: deliveryNotes.lrNumber,
        ewayBillNo: deliveryNotes.ewayBillNo,
        ewayBillDate: deliveryNotes.ewayBillDate,
        totalAmountPaise: deliveryNotes.totalAmountPaise,
      })
      .from(deliveryNotes)
      .where(and(eq(deliveryNotes.id, id), eq(deliveryNotes.companyId, companyId), eq(deliveryNotes.customerId, partyId), eq(deliveryNotes.status, 'approved')))
      .limit(1);

    if (!dn) return reply.code(404).send({ error: 'Delivery challan not found' });

    // Strict projection: never expose cogsRatePaise / cogsAmountPaise
    const lines = await db
      .select({
        id: deliveryNoteLines.id,
        lineNumber: deliveryNoteLines.lineNumber,
        itemCode: items.itemCode,
        itemName: items.itemName,
        deliveredQty: deliveryNoteLines.deliveredQty,
        uom: deliveryNoteLines.uom,
        batchNumber: deliveryNoteLines.batchNumber,
        ratePaise: deliveryNoteLines.ratePaise,
        totalAmountPaise: deliveryNoteLines.totalAmountPaise,
      })
      .from(deliveryNoteLines)
      .innerJoin(items, eq(deliveryNoteLines.itemId, items.id))
      .where(eq(deliveryNoteLines.deliveryId, dn.id))
      .orderBy(asc(deliveryNoteLines.lineNumber));

    return { ...dn, lines };
  });

  app.get('/customer/invoices', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: salesInvoices.id,
        documentNumber: salesInvoices.documentNumber,
        postingDate: salesInvoices.postingDate,
        dueDate: salesInvoices.dueDate,
        supplyType: salesInvoices.supplyType,
        ewayBillNo: salesInvoices.ewayBillNo,
        netAmountPaise: salesInvoices.netAmountPaise,
        taxAmountPaise: salesInvoices.taxAmountPaise,
        totalAmountPaise: salesInvoices.totalAmountPaise,
        receivedAmountPaise: salesInvoices.receivedAmountPaise,
        paymentStatus: salesInvoices.paymentStatus,
        status: salesInvoices.status,
      })
      .from(salesInvoices)
      .where(and(eq(salesInvoices.companyId, companyId), eq(salesInvoices.customerId, partyId), eq(salesInvoices.status, 'approved')))
      .orderBy(desc(salesInvoices.postingDate), desc(salesInvoices.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/customer/invoices/:id', { preHandler: custAuth }, async (request, reply) => {
    const { companyId, partyId } = request.portalUser!;
    const { id } = request.params as { id: string };
    const [inv] = await db
      .select({
        id: salesInvoices.id,
        documentNumber: salesInvoices.documentNumber,
        postingDate: salesInvoices.postingDate,
        dueDate: salesInvoices.dueDate,
        placeOfSupply: salesInvoices.placeOfSupply,
        supplyType: salesInvoices.supplyType,
        ewayBillNo: salesInvoices.ewayBillNo,
        netAmountPaise: salesInvoices.netAmountPaise,
        taxAmountPaise: salesInvoices.taxAmountPaise,
        tcsAmountPaise: salesInvoices.tcsAmountPaise,
        totalAmountPaise: salesInvoices.totalAmountPaise,
        receivedAmountPaise: salesInvoices.receivedAmountPaise,
        paymentStatus: salesInvoices.paymentStatus,
        remarks: salesInvoices.remarks,
      })
      .from(salesInvoices)
      .where(and(eq(salesInvoices.id, id), eq(salesInvoices.companyId, companyId), eq(salesInvoices.customerId, partyId), eq(salesInvoices.status, 'approved')))
      .limit(1);

    if (!inv) return reply.code(404).send({ error: 'Invoice not found' });

    const lines = await db
      .select({
        id: salesInvoiceLines.id,
        lineNumber: salesInvoiceLines.lineNumber,
        itemCode: items.itemCode,
        itemName: items.itemName,
        description: salesInvoiceLines.description,
        hsnSacCode: salesInvoiceLines.hsnSacCode,
        quantity: salesInvoiceLines.quantity,
        uom: salesInvoiceLines.uom,
        ratePaise: salesInvoiceLines.ratePaise,
        discountPaise: salesInvoiceLines.discountPaise,
        netAmountPaise: salesInvoiceLines.netAmountPaise,
        cgstAmountPaise: salesInvoiceLines.cgstAmountPaise,
        sgstAmountPaise: salesInvoiceLines.sgstAmountPaise,
        igstAmountPaise: salesInvoiceLines.igstAmountPaise,
        taxAmountPaise: salesInvoiceLines.taxAmountPaise,
        totalAmountPaise: salesInvoiceLines.totalAmountPaise,
      })
      .from(salesInvoiceLines)
      .innerJoin(items, eq(salesInvoiceLines.itemId, items.id))
      .where(eq(salesInvoiceLines.invoiceId, inv.id))
      .orderBy(asc(salesInvoiceLines.lineNumber));

    return { ...inv, lines };
  });

  app.get('/customer/receipts', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: salesReceipts.id,
        documentNumber: salesReceipts.documentNumber,
        postingDate: salesReceipts.postingDate,
        receiptMode: salesReceipts.receiptMode,
        instrumentNo: salesReceipts.instrumentNo,
        instrumentDate: salesReceipts.instrumentDate,
        bankReference: salesReceipts.bankReference,
        receivedAmountPaise: salesReceipts.receivedAmountPaise,
        status: salesReceipts.status,
      })
      .from(salesReceipts)
      .where(and(eq(salesReceipts.companyId, companyId), eq(salesReceipts.customerId, partyId), eq(salesReceipts.status, 'approved')))
      .orderBy(desc(salesReceipts.postingDate), desc(salesReceipts.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.get('/customer/payment-claims', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    const rows = await db
      .select({
        id: portalPaymentClaims.id,
        salesInvoiceId: portalPaymentClaims.salesInvoiceId,
        invoiceNumber: salesInvoices.documentNumber,
        paymentDate: portalPaymentClaims.paymentDate,
        amountPaise: portalPaymentClaims.amountPaise,
        paymentMode: portalPaymentClaims.paymentMode,
        utrReference: portalPaymentClaims.utrReference,
        notes: portalPaymentClaims.notes,
        status: portalPaymentClaims.status,
        reviewRemarks: portalPaymentClaims.reviewRemarks,
        createdAt: portalPaymentClaims.createdAt,
      })
      .from(portalPaymentClaims)
      .leftJoin(salesInvoices, eq(portalPaymentClaims.salesInvoiceId, salesInvoices.id))
      .where(and(eq(portalPaymentClaims.companyId, companyId), eq(portalPaymentClaims.customerId, partyId)))
      .orderBy(desc(portalPaymentClaims.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/customer/payment-claims', { preHandler: custAuth }, async (request, reply) => {
    const { id: portalUserId, companyId, partyId } = request.portalUser!;
    const parsed = createPaymentClaimSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid payment claim', issues: parsed.error.issues });
    }
    const d = parsed.data;

    if (d.salesInvoiceId) {
      const [inv] = await db
        .select({ id: salesInvoices.id })
        .from(salesInvoices)
        .where(and(eq(salesInvoices.id, d.salesInvoiceId), eq(salesInvoices.companyId, companyId), eq(salesInvoices.customerId, partyId)))
        .limit(1);
      if (!inv) return reply.code(400).send({ error: 'Referenced invoice does not belong to your account' });
    }

    const [created] = await db
      .insert(portalPaymentClaims)
      .values({
        companyId,
        customerId: partyId,
        salesInvoiceId: d.salesInvoiceId ?? null,
        paymentDate: d.paymentDate,
        amountPaise: d.amountPaise,
        paymentMode: d.paymentMode,
        utrReference: d.utrReference.trim(),
        notes: d.notes ?? null,
        status: 'pending_verification',
        createdByPortalUserId: portalUserId,
      })
      .returning();

    return reply.code(201).send(created);
  });

  app.get('/customer/statement', { preHandler: custAuth }, async (request) => {
    const { companyId, partyId } = request.portalUser!;
    return computePartyLedger(companyId, partyId, 'customer');
  });

  // ══════════════════════════════════════════════════════════════════════════
  // 4. INTERNAL ERP ADMIN — PORTAL USER MANAGEMENT & REVIEW QUEUES
  // ══════════════════════════════════════════════════════════════════════════

  const adminPre = [app.authenticate, resolveTenantContext, authorize('settings.company.view')];

  app.get('/admin/users', { preHandler: adminPre }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: portalUsers.id,
        partyType: portalUsers.partyType,
        partyId: portalUsers.partyId,
        email: portalUsers.email,
        fullName: portalUsers.fullName,
        phone: portalUsers.phone,
        isActive: portalUsers.isActive,
        lastLoginAt: portalUsers.lastLoginAt,
        createdAt: portalUsers.createdAt,
        supplierName: suppliers.name,
        supplierCode: suppliers.supplierCode,
        customerName: customers.name,
        customerCode: customers.customerCode,
      })
      .from(portalUsers)
      .leftJoin(suppliers, and(eq(portalUsers.partyType, 'supplier'), eq(portalUsers.partyId, suppliers.id)))
      .leftJoin(customers, and(eq(portalUsers.partyType, 'customer'), eq(portalUsers.partyId, customers.id)))
      .where(eq(portalUsers.companyId, companyId))
      .orderBy(desc(portalUsers.createdAt));

    return {
      data: rows.map((r) => ({
        id: r.id,
        partyType: r.partyType,
        partyId: r.partyId,
        partyName: r.partyType === 'supplier' ? r.supplierName : r.customerName,
        partyCode: r.partyType === 'supplier' ? r.supplierCode : r.customerCode,
        email: r.email,
        fullName: r.fullName,
        phone: r.phone,
        isActive: r.isActive,
        lastLoginAt: r.lastLoginAt,
        createdAt: r.createdAt,
      })),
    };
  });

  app.post('/admin/users', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const parsed = createPortalUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid portal user data', issues: parsed.error.issues });
    }
    const d = parsed.data;
    const email = d.email.trim().toLowerCase();

    // Verify referenced supplier/customer belongs to this company
    if (d.partyType === 'supplier') {
      const [s] = await db
        .select({ id: suppliers.id })
        .from(suppliers)
        .where(and(eq(suppliers.id, d.partyId), eq(suppliers.companyId, companyId)))
        .limit(1);
      if (!s) return reply.code(404).send({ error: 'Supplier not found in active company' });
    } else {
      const [c] = await db
        .select({ id: customers.id })
        .from(customers)
        .where(and(eq(customers.id, d.partyId), eq(customers.companyId, companyId)))
        .limit(1);
      if (!c) return reply.code(404).send({ error: 'Customer not found in active company' });
    }

    const passwordHash = await argon2.hash(d.password);
    const [created] = await db
      .insert(portalUsers)
      .values({
        companyId,
        partyType: d.partyType,
        partyId: d.partyId,
        email,
        passwordHash,
        fullName: d.fullName.trim(),
        phone: d.phone ?? null,
        isActive: true,
        createdBy: request.user.id,
      })
      .returning({
        id: portalUsers.id,
        partyType: portalUsers.partyType,
        partyId: portalUsers.partyId,
        email: portalUsers.email,
        fullName: portalUsers.fullName,
        phone: portalUsers.phone,
        isActive: portalUsers.isActive,
        createdAt: portalUsers.createdAt,
      });

    return reply.code(201).send(created);
  });

  app.patch('/admin/users/:id', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = updatePortalUserSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Invalid update payload', issues: parsed.error.issues });
    }
    const d = parsed.data;
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (d.fullName !== undefined) patch.fullName = d.fullName.trim();
    if (d.phone !== undefined) patch.phone = d.phone;
    if (d.isActive !== undefined) patch.isActive = d.isActive;
    if (d.password !== undefined) patch.passwordHash = await argon2.hash(d.password);

    const [updated] = await db
      .update(portalUsers)
      .set(patch)
      .where(and(eq(portalUsers.id, id), eq(portalUsers.companyId, companyId)))
      .returning({
        id: portalUsers.id,
        email: portalUsers.email,
        fullName: portalUsers.fullName,
        phone: portalUsers.phone,
        isActive: portalUsers.isActive,
      });

    if (!updated) return reply.code(404).send({ error: 'Portal user not found' });

    // Revoke active sessions if disabled or password reset
    if (d.isActive === false || d.password !== undefined) {
      await db.delete(portalSessions).where(eq(portalSessions.portalUserId, id));
    }

    return reply.send(updated);
  });

  app.delete('/admin/users/:id', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const [deleted] = await db
      .delete(portalUsers)
      .where(and(eq(portalUsers.id, id), eq(portalUsers.companyId, companyId)))
      .returning({ id: portalUsers.id });
    if (!deleted) return reply.code(404).send({ error: 'Portal user not found' });
    return reply.send({ ok: true, id: deleted.id });
  });

  // ── Internal Review Queues ─────────────────────────────────────────────────

  app.get('/admin/asns', { preHandler: adminPre }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: portalAsns.id,
        asnNumber: portalAsns.asnNumber,
        supplierName: suppliers.name,
        poNumber: purchaseOrders.documentNumber,
        dispatchDate: portalAsns.dispatchDate,
        expectedArrivalDate: portalAsns.expectedArrivalDate,
        transporterName: portalAsns.transporterName,
        vehicleNo: portalAsns.vehicleNo,
        lrNumber: portalAsns.lrNumber,
        invoiceRefNo: portalAsns.invoiceRefNo,
        status: portalAsns.status,
        reviewRemarks: portalAsns.reviewRemarks,
        createdAt: portalAsns.createdAt,
      })
      .from(portalAsns)
      .innerJoin(suppliers, eq(portalAsns.supplierId, suppliers.id))
      .innerJoin(purchaseOrders, eq(portalAsns.poId, purchaseOrders.id))
      .where(eq(portalAsns.companyId, companyId))
      .orderBy(desc(portalAsns.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/admin/asns/:id/review', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = reviewSchema.safeParse(request.body);
    if (!parsed.success || !['acknowledged', 'received', 'rejected'].includes(parsed.data.status)) {
      return reply.code(400).send({ error: 'Status must be acknowledged, received, or rejected' });
    }
    const [updated] = await db
      .update(portalAsns)
      .set({
        status: parsed.data.status,
        reviewRemarks: parsed.data.reviewRemarks ?? null,
        reviewedBy: request.user.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(portalAsns.id, id), eq(portalAsns.companyId, companyId)))
      .returning();
    if (!updated) return reply.code(404).send({ error: 'ASN not found' });
    return reply.send(updated);
  });

  app.get('/admin/invoice-submissions', { preHandler: adminPre }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: portalInvoiceSubmissions.id,
        supplierName: suppliers.name,
        poNumber: purchaseOrders.documentNumber,
        supplierInvoiceNumber: portalInvoiceSubmissions.supplierInvoiceNumber,
        supplierInvoiceDate: portalInvoiceSubmissions.supplierInvoiceDate,
        invoiceAmountPaise: portalInvoiceSubmissions.invoiceAmountPaise,
        supplierIrn: portalInvoiceSubmissions.supplierIrn,
        attachmentUrl: portalInvoiceSubmissions.attachmentUrl,
        notes: portalInvoiceSubmissions.notes,
        status: portalInvoiceSubmissions.status,
        reviewRemarks: portalInvoiceSubmissions.reviewRemarks,
        createdAt: portalInvoiceSubmissions.createdAt,
      })
      .from(portalInvoiceSubmissions)
      .innerJoin(suppliers, eq(portalInvoiceSubmissions.supplierId, suppliers.id))
      .leftJoin(purchaseOrders, eq(portalInvoiceSubmissions.poId, purchaseOrders.id))
      .where(eq(portalInvoiceSubmissions.companyId, companyId))
      .orderBy(desc(portalInvoiceSubmissions.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/admin/invoice-submissions/:id/review', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = reviewSchema.safeParse(request.body);
    if (!parsed.success || !['accepted', 'rejected'].includes(parsed.data.status)) {
      return reply.code(400).send({ error: 'Status must be accepted or rejected' });
    }
    const [updated] = await db
      .update(portalInvoiceSubmissions)
      .set({
        status: parsed.data.status,
        reviewRemarks: parsed.data.reviewRemarks ?? null,
        reviewedBy: request.user.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(portalInvoiceSubmissions.id, id), eq(portalInvoiceSubmissions.companyId, companyId)))
      .returning();
    if (!updated) return reply.code(404).send({ error: 'Invoice submission not found' });
    return reply.send(updated);
  });

  app.get('/admin/payment-claims', { preHandler: adminPre }, async (request) => {
    const { companyId } = tenant(request);
    const rows = await db
      .select({
        id: portalPaymentClaims.id,
        customerName: customers.name,
        invoiceNumber: salesInvoices.documentNumber,
        paymentDate: portalPaymentClaims.paymentDate,
        amountPaise: portalPaymentClaims.amountPaise,
        paymentMode: portalPaymentClaims.paymentMode,
        utrReference: portalPaymentClaims.utrReference,
        notes: portalPaymentClaims.notes,
        status: portalPaymentClaims.status,
        reviewRemarks: portalPaymentClaims.reviewRemarks,
        createdAt: portalPaymentClaims.createdAt,
      })
      .from(portalPaymentClaims)
      .innerJoin(customers, eq(portalPaymentClaims.customerId, customers.id))
      .leftJoin(salesInvoices, eq(portalPaymentClaims.salesInvoiceId, salesInvoices.id))
      .where(eq(portalPaymentClaims.companyId, companyId))
      .orderBy(desc(portalPaymentClaims.createdAt))
      .limit(200);
    return { data: rows };
  });

  app.post('/admin/payment-claims/:id/review', { preHandler: adminPre }, async (request, reply) => {
    const { companyId } = tenant(request);
    const { id } = request.params as { id: string };
    const parsed = reviewSchema.safeParse(request.body);
    if (!parsed.success || !['verified', 'rejected'].includes(parsed.data.status)) {
      return reply.code(400).send({ error: 'Status must be verified or rejected' });
    }
    const [updated] = await db
      .update(portalPaymentClaims)
      .set({
        status: parsed.data.status,
        reviewRemarks: parsed.data.reviewRemarks ?? null,
        reviewedBy: request.user.id,
        reviewedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(portalPaymentClaims.id, id), eq(portalPaymentClaims.companyId, companyId)))
      .returning();
    if (!updated) return reply.code(404).send({ error: 'Payment claim not found' });
    return reply.send(updated);
  });
}
