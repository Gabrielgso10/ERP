CREATE TYPE "public"."finance_type" AS ENUM('pagar', 'receber');--> statement-breakpoint
CREATE TABLE "finance_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"type" "finance_type" NOT NULL,
	"description" text NOT NULL,
	"category" text,
	"counterparty" text,
	"customer_id" uuid,
	"amount_cents" integer NOT NULL,
	"due_date" date NOT NULL,
	"paid_date" date,
	"paid_amount_cents" integer,
	"payment_method" "payment_method",
	"group_id" uuid,
	"installment" smallint DEFAULT 1 NOT NULL,
	"installments" smallint DEFAULT 1 NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "professional_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finance_entries_due_idx" ON "finance_entries" USING btree ("company_id","type","due_date");--> statement-breakpoint
CREATE INDEX "finance_entries_paid_idx" ON "finance_entries" USING btree ("company_id","paid_date");--> statement-breakpoint
CREATE INDEX "finance_entries_group_idx" ON "finance_entries" USING btree ("group_id");--> statement-breakpoint
ALTER TABLE "sales" ADD CONSTRAINT "sales_professional_id_professionals_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."professionals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sales_professional_idx" ON "sales" USING btree ("company_id","professional_id");--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_amount_ck" CHECK ("amount_cents" > 0 AND ("paid_amount_cents" IS NULL OR "paid_amount_cents" >= 0));--> statement-breakpoint
-- Vendas antigas que vieram da agenda ganham o profissional do agendamento.
UPDATE "sales" SET "professional_id" = a."professional_id" FROM "appointments" a WHERE a."sale_id" = "sales"."id" AND "sales"."professional_id" IS NULL;
