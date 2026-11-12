ALTER TABLE "scans" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "scans_created_at_idx" ON "scans" USING btree ("created_at");--> statement-breakpoint
-- Hand-written: scans saved before this column started when they finished, at the latest.
UPDATE "scans" SET "created_at" = coalesce(least("profiled_at", "failed_at"), "created_at");
