ALTER TYPE "public"."payment_method" ADD VALUE 'crediario';--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "sale_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "cash_register_id" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "received_by" uuid;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "credit_cents" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_cash_register_id_cash_registers_id_fk" FOREIGN KEY ("cash_register_id") REFERENCES "public"."cash_registers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "finance_entries" ADD CONSTRAINT "finance_entries_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "finance_entries_sale_idx" ON "finance_entries" USING btree ("sale_id") WHERE sale_id is not null;--> statement-breakpoint
CREATE INDEX "finance_entries_register_idx" ON "finance_entries" USING btree ("cash_register_id") WHERE cash_register_id is not null;