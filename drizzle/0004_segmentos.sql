CREATE TYPE "public"."category_kind" AS ENUM('produto', 'servico', 'pagar', 'receber');--> statement-breakpoint
CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" "category_kind" NOT NULL,
	"name" text NOT NULL,
	"position" smallint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "modules" text[];--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "onboarded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "terms" jsonb;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "services" ADD COLUMN "category" text;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_company_kind_name_uq" ON "categories" USING btree ("company_id","kind",lower("name"));--> statement-breakpoint
-- Empresas criadas antes do cadastro inicial já estão em uso: não mandar para /configurar.
UPDATE "companies" SET "onboarded_at" = now() WHERE "onboarded_at" IS NULL;
