CREATE TABLE "stores" (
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
	CONSTRAINT "stores_canonical_url_unique" UNIQUE("canonical_url"),
	CONSTRAINT "stores_status_check" CHECK ("stores"."status" in ('loading', 'ready', 'failed')),
	CONSTRAINT "stores_ready_has_profile" CHECK ("stores"."status" <> 'ready' or "stores"."profile" is not null),
	CONSTRAINT "stores_failed_has_error" CHECK ("stores"."status" <> 'failed' or ("stores"."error_kind" is not null and "stores"."failed_at" is not null))
);
--> statement-breakpoint
CREATE INDEX "stores_user_id_idx" ON "stores" USING btree ("user_id");