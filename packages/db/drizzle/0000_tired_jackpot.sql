CREATE TABLE "scans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"canonical_url" text NOT NULL,
	"name" text,
	"description" text,
	"status" text DEFAULT 'loading' NOT NULL,
	"profile" jsonb,
	"profiled_at" timestamp with time zone,
	"error_kind" text,
	"error_message" text,
	"failed_at" timestamp with time zone,
	CONSTRAINT "scans_canonical_url_unique" UNIQUE("canonical_url"),
	CONSTRAINT "scans_status_check" CHECK ("scans"."status" in ('loading', 'ready', 'failed')),
	CONSTRAINT "scans_ready_has_profile" CHECK ("scans"."status" <> 'ready' or "scans"."profile" is not null),
	CONSTRAINT "scans_failed_has_error" CHECK ("scans"."status" <> 'failed' or ("scans"."error_kind" is not null and "scans"."failed_at" is not null))
);
--> statement-breakpoint
CREATE INDEX "scans_user_id_idx" ON "scans" USING btree ("user_id");