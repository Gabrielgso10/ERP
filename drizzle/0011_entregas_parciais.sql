ALTER TABLE "purchase_items" ADD COLUMN "received_qty" numeric(14, 3) DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "balance_closed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "receipts" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- As entregas registradas antes da migração sempre eram integrais.
UPDATE "purchase_items" i SET "received_qty" = i.quantity
FROM "purchases" p WHERE p.id = i.purchase_id AND p.company_id = i.company_id
AND p.received_date IS NOT NULL;
