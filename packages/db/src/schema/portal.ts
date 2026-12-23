import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  bigint,
  numeric,
  date,
  timestamp,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { companies } from './company.js';
import { users } from './auth.js';
import { suppliers, purchaseOrders, purchaseOrderLines } from './purchase.js';
import { customers, salesInvoices } from './sales.js';
import { items } from './inventory.js';

// ─── External Portal Users (GAP 11: Vendor & Customer Self-Service Portal) ───
// Completely isolated from internal ERP `users` table so external parties can
// never authenticate into internal ERP endpoints.

export const portalUsers = pgTable(
  'portal_users',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),

    /** 'supplier' | 'customer' */
    partyType: varchar('party_type', { length: 20 }).notNull(),
    /** suppliers.id or customers.id within the same companyId */
    partyId: uuid('party_id').notNull(),

    email: varchar('email', { length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: varchar('full_name', { length: 255 }).notNull(),
    phone: varchar('phone', { length: 30 }),
    isActive: boolean('is_active').default(true).notNull(),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),

    createdBy: uuid('created_by').references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    companyEmailUq: unique('portal_users_company_email_uq').on(t.companyId, t.email),
    emailIdx: index('portal_users_email_idx').on(t.email),
    partyIdx: index('portal_users_company_party_idx').on(t.companyId, t.partyType, t.partyId),
  })
);

// ─── Isolated Portal Sessions (refresh tokens) ───────────────────────────────

export const portalSessions = pgTable(
  'portal_sessions',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    portalUserId: uuid('portal_user_id')
      .notNull()
      .references(() => portalUsers.id, { onDelete: 'cascade' }),
    refreshToken: text('refresh_token').notNull().unique(),
    userAgent: text('user_agent'),
    ipAddress: varchar('ip_address', { length: 45 }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    userIdx: index('portal_sessions_user_id_idx').on(t.portalUserId),
    expiryIdx: index('portal_sessions_expires_at_idx').on(t.expiresAt),
  })
);

// ─── Supplier Advance Shipping Notices (ASN) ─────────────────────────────────
// External staging workflow — never directly posts to stock_ledger_entries.
// Internal warehouse staff reviews and creates/approves the actual GRN.

export const portalAsns = pgTable(
  'portal_asns',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    poId: uuid('po_id')
      .notNull()
      .references(() => purchaseOrders.id, { onDelete: 'restrict' }),

    asnNumber: varchar('asn_number', { length: 50 }).notNull(),
    dispatchDate: date('dispatch_date').notNull(),
    expectedArrivalDate: date('expected_arrival_date'),
    transporterName: varchar('transporter_name', { length: 255 }),
    vehicleNo: varchar('vehicle_no', { length: 30 }),
    lrNumber: varchar('lr_number', { length: 60 }),
    invoiceRefNo: varchar('invoice_ref_no', { length: 60 }),
    invoiceRefDate: date('invoice_ref_date'),
    remarks: text('remarks'),

    /** 'submitted' | 'acknowledged' | 'received' | 'rejected' */
    status: varchar('status', { length: 20 }).default('submitted').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewRemarks: text('review_remarks'),

    createdByPortalUserId: uuid('created_by_portal_user_id')
      .notNull()
      .references(() => portalUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    companyAsnUq: unique('portal_asns_company_number_uq').on(t.companyId, t.asnNumber),
    companySupplierIdx: index('portal_asns_company_supplier_idx').on(t.companyId, t.supplierId),
    poIdx: index('portal_asns_po_idx').on(t.poId),
    statusIdx: index('portal_asns_company_status_idx').on(t.companyId, t.status),
  })
);

export const portalAsnLines = pgTable(
  'portal_asn_lines',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    asnId: uuid('asn_id')
      .notNull()
      .references(() => portalAsns.id, { onDelete: 'cascade' }),
    poLineId: uuid('po_line_id').references(() => purchaseOrderLines.id),
    itemId: uuid('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'restrict' }),
    shippedQty: numeric('shipped_qty', { precision: 18, scale: 4 }).notNull(),
    uom: varchar('uom', { length: 20 }).notNull(),
    batchNumber: varchar('batch_number', { length: 100 }),
    expiryDate: date('expiry_date'),
  },
  (t) => ({
    asnIdx: index('portal_asn_lines_asn_idx').on(t.asnId),
    itemIdx: index('portal_asn_lines_item_idx').on(t.itemId),
  })
);

// ─── Supplier Invoice Submissions (Metadata / Reference Queue) ────────────────
// Never directly posts GL or AP liability — internal AP team reviews and books
// via standard 3-way match Purchase Invoice workflow.

export const portalInvoiceSubmissions = pgTable(
  'portal_invoice_submissions',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    supplierId: uuid('supplier_id')
      .notNull()
      .references(() => suppliers.id, { onDelete: 'restrict' }),
    poId: uuid('po_id').references(() => purchaseOrders.id),

    supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 60 }).notNull(),
    supplierInvoiceDate: date('supplier_invoice_date').notNull(),
    invoiceAmountPaise: bigint('invoice_amount_paise', { mode: 'number' }).notNull(),
    supplierIrn: varchar('supplier_irn', { length: 64 }),
    attachmentUrl: text('attachment_url'),
    notes: text('notes'),

    /** 'pending_review' | 'accepted' | 'rejected' */
    status: varchar('status', { length: 20 }).default('pending_review').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewRemarks: text('review_remarks'),

    createdByPortalUserId: uuid('created_by_portal_user_id')
      .notNull()
      .references(() => portalUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    companySupplierIdx: index('portal_inv_sub_company_supplier_idx').on(t.companyId, t.supplierId),
    statusIdx: index('portal_inv_sub_company_status_idx').on(t.companyId, t.status),
  })
);

// ─── Customer Payment Claims / Online Payment Intimations ────────────────────
// Never directly posts GL or AR settlement — internal AR/Finance verifies bank
// credit and records a standard Sales Receipt.

export const portalPaymentClaims = pgTable(
  'portal_payment_claims',
  {
    id: uuid('id').default(sql`gen_random_uuid()`).primaryKey(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id, { onDelete: 'cascade' }),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'restrict' }),
    salesInvoiceId: uuid('sales_invoice_id').references(() => salesInvoices.id),

    paymentDate: date('payment_date').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    paymentMode: varchar('payment_mode', { length: 30 }).default('bank_transfer').notNull(),
    utrReference: varchar('utr_reference', { length: 100 }).notNull(),
    notes: text('notes'),

    /** 'pending_verification' | 'verified' | 'rejected' */
    status: varchar('status', { length: 20 }).default('pending_verification').notNull(),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewRemarks: text('review_remarks'),

    createdByPortalUserId: uuid('created_by_portal_user_id')
      .notNull()
      .references(() => portalUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    companyCustomerIdx: index('portal_pay_claims_company_customer_idx').on(t.companyId, t.customerId),
    statusIdx: index('portal_pay_claims_company_status_idx').on(t.companyId, t.status),
  })
);
