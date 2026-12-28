CREATE TABLE "job_functions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"name" text NOT NULL,
	"permissions" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "function_id" uuid;--> statement-breakpoint
ALTER TABLE "job_functions" ADD CONSTRAINT "job_functions_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "job_functions_name_uq" ON "job_functions" USING btree ("company_id",lower("name"));--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_function_id_job_functions_id_fk" FOREIGN KEY ("function_id") REFERENCES "public"."job_functions"("id") ON DELETE set null ON UPDATE no action;