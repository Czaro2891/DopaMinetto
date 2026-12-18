import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export type InvoiceLine = {
  description: string;
  quantity: string;
  unit: string;
  unitPriceNet: string;
  vatRate: number;
  /** True only when the line is VAT-exempt ("zw."), not merely 0% VAT. */
  vatExempt?: boolean;
  netAmount: string;
  vatAmount: string;
  grossAmount: string;
};

export const appUsers = pgTable("app_users", {
  id: integer("id").primaryKey().default(1),
  fullName: varchar("full_name", { length: 120 }).notNull(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const appSessions = pgTable(
  "app_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: integer("user_id").notNull().references(() => appUsers.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("app_sessions_token_hash_uidx").on(table.tokenHash)],
);

export const appRateLimits = pgTable("app_rate_limits", {
  key: varchar("key", { length: 180 }).primaryKey(),
  count: integer("count").notNull().default(0),
  resetsAt: timestamp("resets_at", { withTimezone: true }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 180 }).notNull(),
    nip: varchar("nip", { length: 10 }),
    street: varchar("street", { length: 180 }),
    postalCode: varchar("postal_code", { length: 12 }),
    city: varchar("city", { length: 100 }),
    email: varchar("email", { length: 254 }),
    countryCode: varchar("country_code", { length: 2 }).notNull().default("PL"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("customers_name_idx").on(table.name), uniqueIndex("customers_nip_uidx").on(table.nip)],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 180 }).notNull(),
    unit: varchar("unit", { length: 32 }).notNull().default("usł."),
    netPrice: numeric("net_price", { precision: 12, scale: 2 }).notNull(),
    vatRate: integer("vat_rate").notNull().default(23),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("services_active_idx").on(table.active)],
);

export const companySettings = pgTable("company_settings", {
  id: integer("id").primaryKey().default(1),
  companyName: varchar("company_name", { length: 180 }).notNull().default(""),
  nip: varchar("nip", { length: 10 }),
  street: varchar("street", { length: 180 }),
  postalCode: varchar("postal_code", { length: 12 }),
  city: varchar("city", { length: 100 }),
  bankAccount: varchar("bank_account", { length: 34 }),
  incomeTaxForm: varchar("income_tax_form", { length: 30 }).notNull().default("SCALE"),
  vatStatus: varchar("vat_status", { length: 20 }).notNull().default("UNKNOWN"),
  vatExemptionType: varchar("vat_exemption_type", { length: 50 }),
  vatExemptionBasis: varchar("vat_exemption_basis", { length: 500 }),
  vatExemptionDescription: varchar("vat_exemption_description", { length: 500 }),
  vatUeStatus: varchar("vat_ue_status", { length: 20 }).notNull().default("INACTIVE"),
  ksefEnvironment: varchar("ksef_environment", { length: 10 }).notNull().default("TEST"),
  ksefToken: text("ksef_token"),
  defaultPaymentDays: integer("default_payment_days").default(14),
  onboardingCompleted: boolean("onboarding_completed").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const invoiceSequences = pgTable("invoice_sequences", {
  year: integer("year").primaryKey(),
  nextNumber: integer("next_number").notNull(),
});

export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: varchar("number", { length: 32 }).notNull(),
    customerId: uuid("customer_id").notNull().references(() => customers.id, { onDelete: "restrict" }),
    issueDate: date("issue_date").notNull(),
    saleDate: date("sale_date").notNull(),
    dueDate: date("due_date").notNull(),
    paymentDays: integer("payment_days").notNull().default(14),
    status: varchar("status", { length: 24 }).notNull().default("draft"),
    paymentStatus: varchar("payment_status", { length: 16 }).notNull().default("unpaid"),
    netTotal: numeric("net_total", { precision: 14, scale: 2 }).notNull(),
    vatTotal: numeric("vat_total", { precision: 14, scale: 2 }).notNull(),
    grossTotal: numeric("gross_total", { precision: 14, scale: 2 }).notNull(),
    items: jsonb("items").$type<InvoiceLine[]>().notNull(),
    note: text("note"),
    idempotencyKey: varchar("idempotency_key", { length: 64 }).notNull(),
    ksefStatus: varchar("ksef_status", { length: 24 }).notNull().default("not_started"),
    ksefReference: varchar("ksef_reference", { length: 100 }),
    ksefNumber: varchar("ksef_number", { length: 100 }),
    ksefUpo: text("ksef_upo"),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    createdBy: integer("created_by").references(() => appUsers.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("invoices_number_uidx").on(table.number),
    uniqueIndex("invoices_idempotency_key_uidx").on(table.idempotencyKey),
    index("invoices_created_at_idx").on(table.createdAt),
    index("invoices_status_idx").on(table.status, table.paymentStatus),
  ],
);

// One irreversible claim per local invoice. Even a failed or interrupted attempt
// remains recorded until an operator has established its outcome.
export const ksefAttempts = pgTable("ksef_attempts", {
  invoiceId: uuid("invoice_id").primaryKey().references(() => invoices.id, { onDelete: "restrict" }),
  environment: varchar("environment", { length: 10 }).notNull(),
  sellerNip: varchar("seller_nip", { length: 10 }).notNull(),
  invoiceHash: varchar("invoice_hash", { length: 44 }).notNull(),
  sessionReference: varchar("session_reference", { length: 100 }),
  invoiceReference: varchar("invoice_reference", { length: 100 }),
  state: varchar("state", { length: 24 }).notNull().default("claimed"),
  statusCode: integer("status_code"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: integer("actor_id").references(() => appUsers.id, { onDelete: "set null" }),
    action: varchar("action", { length: 80 }).notNull(),
    entityType: varchar("entity_type", { length: 40 }).notNull(),
    entityId: varchar("entity_id", { length: 100 }),
    metadata: jsonb("metadata").$type<Record<string, string | number | boolean | null>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("audit_logs_created_at_idx").on(table.createdAt)],
);
