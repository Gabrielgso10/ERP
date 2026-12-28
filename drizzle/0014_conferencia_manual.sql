ALTER TABLE "fiscal_documents" ADD COLUMN "check_log" jsonb DEFAULT '[]'::jsonb NOT NULL;
