CREATE INDEX "sales_customer_idx" ON "sales" USING btree ("customer_id","created_at") WHERE customer_id is not null;--> statement-breakpoint
CREATE INDEX "stock_movements_sale_idx" ON "stock_movements" USING btree ("sale_id") WHERE sale_id is not null;--> statement-breakpoint
CREATE INDEX "stock_movements_purchase_idx" ON "stock_movements" USING btree ("purchase_id") WHERE purchase_id is not null;--> statement-breakpoint
CREATE INDEX "stock_movements_production_idx" ON "stock_movements" USING btree ("production_id") WHERE production_id is not null;