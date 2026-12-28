CREATE TYPE "public"."schedule_block_kind" AS ENUM('folga', 'ferias', 'feriado', 'outro');--> statement-breakpoint
CREATE TABLE "schedule_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"professional_id" uuid,
	"kind" "schedule_block_kind" NOT NULL,
	"description" text,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"start_min" integer,
	"end_min" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "schedule_blocks_period" CHECK ("schedule_blocks"."end_date" >= "schedule_blocks"."start_date"),
	CONSTRAINT "schedule_blocks_hours" CHECK (("schedule_blocks"."start_min" is null and "schedule_blocks"."end_min" is null) or ("schedule_blocks"."start_min" is not null and "schedule_blocks"."end_min" is not null and "schedule_blocks"."start_min" >= 0 and "schedule_blocks"."end_min" > "schedule_blocks"."start_min" and "schedule_blocks"."end_min" <= 1440))
);
--> statement-breakpoint
ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_professional_id_professionals_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."professionals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "schedule_blocks_company_idx" ON "schedule_blocks" USING btree ("company_id","end_date");--> statement-breakpoint
CREATE INDEX "schedule_blocks_professional_idx" ON "schedule_blocks" USING btree ("professional_id");