CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"scan_id" uuid NOT NULL,
	"persona_id" uuid NOT NULL,
	"role" text NOT NULL,
	"type" text NOT NULL,
	"text" text NOT NULL,
	"url" text,
	"data" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_role_check" CHECK ("messages"."role" in ('persona', 'system')),
	CONSTRAINT "messages_type_check" CHECK ("messages"."type" in ('info', 'action', 'content_issue', 'ux_issue', 'decision', 'error')),
	CONSTRAINT "messages_text_check" CHECK (length(trim("messages"."text")) > 0),
	CONSTRAINT "messages_data_check" CHECK ("messages"."data" is null or jsonb_typeof("messages"."data") = 'object'),
	CONSTRAINT "messages_error_from_system" CHECK ("messages"."type" <> 'error' or "messages"."role" = 'system'),
	CONSTRAINT "messages_evidence_has_url" CHECK ("messages"."type" not in ('content_issue', 'ux_issue', 'decision') or "messages"."url" is not null)
);
--> statement-breakpoint
CREATE TABLE "screenshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"caption" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "screenshots_filename_key" UNIQUE("filename"),
	CONSTRAINT "screenshots_filename_check" CHECK (length(trim("screenshots"."filename")) > 0),
	CONSTRAINT "screenshots_caption_check" CHECK ("screenshots"."caption" is null or length(trim("screenshots"."caption")) > 0)
);
--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_status" text;--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_outcome" text;--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_error_kind" text;--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_error_message" text;--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "personas" ADD COLUMN "visit_finished_at" timestamp with time zone;--> statement-breakpoint
-- Before the foreign key from messages, which needs it.
ALTER TABLE "personas" ADD CONSTRAINT "personas_id_scan_key" UNIQUE("id","scan_id");--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_persona_scan_fkey" FOREIGN KEY ("persona_id","scan_id") REFERENCES "public"."personas"("id","scan_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "screenshots" ADD CONSTRAINT "screenshots_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messages_persona_id_id_idx" ON "messages" USING btree ("persona_id","id");--> statement-breakpoint
CREATE INDEX "messages_scan_id_type_idx" ON "messages" USING btree ("scan_id","type");--> statement-breakpoint
CREATE INDEX "screenshots_message_id_idx" ON "screenshots" USING btree ("message_id");--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_status_check" CHECK ("personas"."visit_status" is null or "personas"."visit_status" in ('queued', 'running', 'finished', 'failed'));--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_outcome_check" CHECK ("personas"."visit_outcome" is null or ("personas"."visit_status" = 'finished' and "personas"."visit_outcome" in ('would_buy', 'not_buying', 'ran_out_of_time', 'stopped')));--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_needs_ready" CHECK ("personas"."visit_status" is null or "personas"."status" = 'ready');--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_started_has_time" CHECK ("personas"."visit_status" not in ('running', 'finished') or "personas"."visit_started_at" is not null);--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_finished_has_outcome" CHECK ("personas"."visit_status" <> 'finished' or ("personas"."visit_outcome" is not null and "personas"."visit_finished_at" is not null));--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_visit_failed_has_error" CHECK ("personas"."visit_status" <> 'failed' or ("personas"."visit_error_kind" is not null and "personas"."visit_finished_at" is not null));