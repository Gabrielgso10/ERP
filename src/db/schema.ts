import {
  boolean,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Multi-empresa (multi-tenant): toda tabela de negócio tem `companyId`.
 * Nunca consulte essas tabelas sem filtrar pela empresa da sessão
 * (use os helpers em src/server/*).
 */

export const segmentEnum = pgEnum("segment", [
  "padaria",
  "salao",
  "barbearia",
  "comercio",
  "outro",
]);

export const roleEnum = pgEnum("role", ["owner", "admin", "staff"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const companies = pgTable("companies", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  tradeName: text("trade_name"),
  cnpj: text("cnpj"),
  segment: segmentEnum("segment").notNull().default("outro"),
  ...timestamps,
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    passwordHash: text("password_hash").notNull(),
    role: roleEnum("role").notNull().default("staff"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [uniqueIndex("users_email_uq").on(t.email), index("users_company_idx").on(t.companyId)],
);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    document: text("document"), // CPF ou CNPJ, só dígitos
    phone: text("phone"),
    email: text("email"),
    birthDate: date("birth_date"),
    zipCode: text("zip_code"),
    street: text("street"),
    number: text("number"),
    district: text("district"),
    city: text("city"),
    state: text("state"),
    notes: text("notes"),
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("customers_company_idx").on(t.companyId, t.name)],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sku: text("sku"),
    barcode: text("barcode"), // GTIN/EAN
    unit: text("unit").notNull().default("UN"), // UN, KG, L, CX...
    priceCents: integer("price_cents").notNull().default(0),
    costCents: integer("cost_cents").notNull().default(0),
    stockQty: numeric("stock_qty", { precision: 14, scale: 3 }).notNull().default("0"),
    minStock: numeric("min_stock", { precision: 14, scale: 3 }).notNull().default("0"),
    ncm: text("ncm"), // necessário para NF-e/NFC-e
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [
    index("products_company_idx").on(t.companyId, t.name),
    uniqueIndex("products_company_sku_uq").on(t.companyId, t.sku),
  ],
);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull().default(0),
    durationMin: integer("duration_min").notNull().default(30),
    serviceCode: text("service_code"), // item da lista de serviços (NFS-e)
    active: boolean("active").notNull().default(true),
    ...timestamps,
  },
  (t) => [index("services_company_idx").on(t.companyId, t.name)],
);

export type Company = typeof companies.$inferSelect;
export type User = typeof users.$inferSelect;
export type Customer = typeof customers.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Service = typeof services.$inferSelect;
