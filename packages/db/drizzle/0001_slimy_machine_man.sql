ALTER TABLE "scans" DROP CONSTRAINT "scans_canonical_url_unique";--> statement-breakpoint
CREATE INDEX "scans_canonical_url_idx" ON "scans" USING btree ("canonical_url");