-- GAP 11: Vendor & Customer Self-Service Portal
-- Strictly additive migration. External portal identities & staging queues
-- never mutate stock_ledger_entries or journal_entries directly.

CREATE TABLE IF NOT EXISTS "portal_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"party_type" varchar(20) NOT NULL CHECK ("party_type" IN ('supplier', 'customer')),
	"party_id" uuid NOT NULL,
	"email" varchar(255) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(255) NOT NULL,
	"phone" varchar(30),
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_by" uuid REFERENCES "users"("id"),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_users_company_email_uq" UNIQUE("company_id", "email")
);

CREATE INDEX IF NOT EXISTS "portal_users_email_idx" ON "portal_users" ("email");
CREATE INDEX IF NOT EXISTS "portal_users_company_party_idx" ON "portal_users" ("company_id", "party_type", "party_id");

CREATE TABLE IF NOT EXISTS "portal_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"portal_user_id" uuid NOT NULL REFERENCES "portal_users"("id") ON DELETE cascade,
	"refresh_token" text NOT NULL UNIQUE,
	"user_agent" text,
	"ip_address" varchar(45),
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "portal_sessions_user_id_idx" ON "portal_sessions" ("portal_user_id");
CREATE INDEX IF NOT EXISTS "portal_sessions_expires_at_idx" ON "portal_sessions" ("expires_at");

CREATE TABLE IF NOT EXISTS "portal_asns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"supplier_id" uuid NOT NULL REFERENCES "suppliers"("id") ON DELETE restrict,
	"po_id" uuid NOT NULL REFERENCES "purchase_orders"("id") ON DELETE restrict,
	"asn_number" varchar(50) NOT NULL,
	"dispatch_date" date NOT NULL,
	"expected_arrival_date" date,
	"transporter_name" varchar(255),
	"vehicle_no" varchar(30),
	"lr_number" varchar(60),
	"invoice_ref_no" varchar(60),
	"invoice_ref_date" date,
	"remarks" text,
	"status" varchar(20) DEFAULT 'submitted' NOT NULL CHECK ("status" IN ('submitted', 'acknowledged', 'received', 'rejected')),
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_remarks" text,
	"created_by_portal_user_id" uuid NOT NULL REFERENCES "portal_users"("id") ON DELETE restrict,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "portal_asns_company_number_uq" UNIQUE("company_id", "asn_number")
);

CREATE INDEX IF NOT EXISTS "portal_asns_company_supplier_idx" ON "portal_asns" ("company_id", "supplier_id");
CREATE INDEX IF NOT EXISTS "portal_asns_po_idx" ON "portal_asns" ("po_id");
CREATE INDEX IF NOT EXISTS "portal_asns_company_status_idx" ON "portal_asns" ("company_id", "status");

CREATE TABLE IF NOT EXISTS "portal_asn_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"asn_id" uuid NOT NULL REFERENCES "portal_asns"("id") ON DELETE cascade,
	"po_line_id" uuid REFERENCES "purchase_order_lines"("id"),
	"item_id" uuid NOT NULL REFERENCES "items"("id") ON DELETE restrict,
	"shipped_qty" numeric(18, 4) NOT NULL CHECK ("shipped_qty" > 0),
	"uom" varchar(20) NOT NULL,
	"batch_number" varchar(100),
	"expiry_date" date
);

CREATE INDEX IF NOT EXISTS "portal_asn_lines_asn_idx" ON "portal_asn_lines" ("asn_id");
CREATE INDEX IF NOT EXISTS "portal_asn_lines_item_idx" ON "portal_asn_lines" ("item_id");

CREATE TABLE IF NOT EXISTS "portal_invoice_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"supplier_id" uuid NOT NULL REFERENCES "suppliers"("id") ON DELETE restrict,
	"po_id" uuid REFERENCES "purchase_orders"("id"),
	"supplier_invoice_number" varchar(60) NOT NULL,
	"supplier_invoice_date" date NOT NULL,
	"invoice_amount_paise" bigint NOT NULL CHECK ("invoice_amount_paise" > 0),
	"supplier_irn" varchar(64),
	"attachment_url" text,
	"notes" text,
	"status" varchar(20) DEFAULT 'pending_review' NOT NULL CHECK ("status" IN ('pending_review', 'accepted', 'rejected')),
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_remarks" text,
	"created_by_portal_user_id" uuid NOT NULL REFERENCES "portal_users"("id") ON DELETE restrict,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "portal_inv_sub_company_supplier_idx" ON "portal_invoice_submissions" ("company_id", "supplier_id");
CREATE INDEX IF NOT EXISTS "portal_inv_sub_company_status_idx" ON "portal_invoice_submissions" ("company_id", "status");

CREATE TABLE IF NOT EXISTS "portal_payment_claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"customer_id" uuid NOT NULL REFERENCES "customers"("id") ON DELETE restrict,
	"sales_invoice_id" uuid REFERENCES "sales_invoices"("id"),
	"payment_date" date NOT NULL,
	"amount_paise" bigint NOT NULL CHECK ("amount_paise" > 0),
	"payment_mode" varchar(30) DEFAULT 'bank_transfer' NOT NULL,
	"utr_reference" varchar(100) NOT NULL,
	"notes" text,
	"status" varchar(20) DEFAULT 'pending_verification' NOT NULL CHECK ("status" IN ('pending_verification', 'verified', 'rejected')),
	"reviewed_by" uuid REFERENCES "users"("id"),
	"reviewed_at" timestamp with time zone,
	"review_remarks" text,
	"created_by_portal_user_id" uuid NOT NULL REFERENCES "portal_users"("id") ON DELETE restrict,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "portal_pay_claims_company_customer_idx" ON "portal_payment_claims" ("company_id", "customer_id");
CREATE INDEX IF NOT EXISTS "portal_pay_claims_company_status_idx" ON "portal_payment_claims" ("company_id", "status");
