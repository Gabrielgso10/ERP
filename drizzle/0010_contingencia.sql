ALTER TYPE "public"."fiscal_status" ADD VALUE 'contingencia';--> statement-breakpoint
DROP INDEX "fiscal_documents_one_active_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_documents_one_active_uq" ON "fiscal_documents" USING btree ("sale_id","kind") WHERE status not in ('rejeitado', 'cancelado', 'erro');