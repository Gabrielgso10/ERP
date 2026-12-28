CREATE TABLE "discarded_sale_requests" (
	"company_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "discarded_sale_requests" ADD CONSTRAINT "discarded_sale_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discarded_sale_requests" ADD CONSTRAINT "discarded_sale_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "discarded_sale_requests_uq" ON "discarded_sale_requests" USING btree ("company_id","request_id");