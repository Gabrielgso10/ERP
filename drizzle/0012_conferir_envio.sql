ALTER TABLE "fiscal_documents" ADD COLUMN "needs_check" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "fiscal_documents" ADD COLUMN "sending_until" timestamp with time zone;