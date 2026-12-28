ALTER TABLE "sale_items"
  ADD COLUMN "commission_bps" integer,
  ADD COLUMN "commission_cents" integer,
  ADD CONSTRAINT "sale_items_commission_pair" CHECK (
    (commission_bps IS NULL AND commission_cents IS NULL) OR
    (commission_bps IS NOT NULL AND commission_cents IS NOT NULL
     AND commission_bps BETWEEN 0 AND 10000 AND commission_cents >= 0)
  );
