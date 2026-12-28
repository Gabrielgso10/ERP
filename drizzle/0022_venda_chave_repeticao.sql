ALTER TABLE "sales" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "request_hash" text;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_company_request_uq" ON "sales" USING btree ("company_id","request_id") WHERE request_id is not null;