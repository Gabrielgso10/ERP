CREATE TYPE "public"."fiscal_environment" AS ENUM('simulacao', 'homologacao', 'producao');--> statement-breakpoint
CREATE TYPE "public"."fiscal_kind" AS ENUM('nfce', 'nfse');--> statement-breakpoint
CREATE TYPE "public"."fiscal_status" AS ENUM('simulado', 'processando', 'autorizado', 'rejeitado', 'cancelado', 'erro');--> statement-breakpoint
CREATE TABLE "fiscal_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"sale_id" uuid NOT NULL,
	"kind" "fiscal_kind" NOT NULL,
	"environment" "fiscal_environment" NOT NULL,
	"status" "fiscal_status" NOT NULL,
	"series" text NOT NULL,
	"number" integer NOT NULL,
	"total_cents" integer NOT NULL,
	"access_key" text,
	"protocol" text,
	"qr_code_url" text,
	"xml" text,
	"payload" jsonb,
	"message" text,
	"user_id" uuid,
	"canceled_at" timestamp with time zone,
	"cancel_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fiscal_sequences" (
	"company_id" uuid NOT NULL,
	"kind" "fiscal_kind" NOT NULL,
	"series" text NOT NULL,
	"environment" "fiscal_environment" NOT NULL,
	"last_number" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "fiscal_settings" (
	"company_id" uuid PRIMARY KEY NOT NULL,
	"environment" "fiscal_environment" DEFAULT 'simulacao' NOT NULL,
	"nfce_enabled" boolean DEFAULT false NOT NULL,
	"nfse_enabled" boolean DEFAULT false NOT NULL,
	"auto_emit" boolean DEFAULT false NOT NULL,
	"legal_name" text,
	"trade_name" text,
	"cnpj" text,
	"state_registration" text,
	"municipal_registration" text,
	"crt" smallint DEFAULT 1 NOT NULL,
	"simples_option" smallint DEFAULT 3 NOT NULL,
	"city_ibge" text,
	"street" text,
	"number" text,
	"complement" text,
	"district" text,
	"city" text,
	"state" text,
	"zip_code" text,
	"phone" text,
	"nfce_series" text DEFAULT '1' NOT NULL,
	"dps_series" text DEFAULT '1' NOT NULL,
	"csc_id" integer,
	"csc_enc" text,
	"default_cfop" text DEFAULT '5102' NOT NULL,
	"default_csosn" text DEFAULT '102' NOT NULL,
	"default_ncm" text,
	"default_service_code" text,
	"cert_enc" text,
	"cert_password_enc" text,
	"cert_subject" text,
	"cert_valid_to" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"success" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "cfop" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "csosn" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "must_change_password" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_login_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_sale_id_sales_id_fk" FOREIGN KEY ("sale_id") REFERENCES "public"."sales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_documents" ADD CONSTRAINT "fiscal_documents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_sequences" ADD CONSTRAINT "fiscal_sequences_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fiscal_settings" ADD CONSTRAINT "fiscal_settings_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fiscal_documents_company_idx" ON "fiscal_documents" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "fiscal_documents_sale_idx" ON "fiscal_documents" USING btree ("sale_id");--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_documents_one_active_uq" ON "fiscal_documents" USING btree ("sale_id","kind") WHERE status in ('simulado', 'processando', 'autorizado');--> statement-breakpoint
CREATE UNIQUE INDEX "fiscal_sequences_uq" ON "fiscal_sequences" USING btree ("company_id","kind","series","environment");--> statement-breakpoint
CREATE INDEX "login_attempts_key_idx" ON "login_attempts" USING btree ("key","created_at");