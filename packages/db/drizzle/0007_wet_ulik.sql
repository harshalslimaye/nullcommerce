CREATE TABLE "personas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scan_id" uuid NOT NULL,
	"template_id" uuid,
	"status" text DEFAULT 'loading' NOT NULL,
	"persona" jsonb,
	"description" text,
	"error_kind" text,
	"error_message" text,
	"failed_at" timestamp with time zone,
	CONSTRAINT "personas_scan_template_key" UNIQUE("scan_id","template_id"),
	CONSTRAINT "personas_status_check" CHECK ("personas"."status" in ('loading', 'ready', 'failed')),
	CONSTRAINT "personas_persona_check" CHECK ("personas"."persona" is null or jsonb_typeof("personas"."persona") = 'object'),
	CONSTRAINT "personas_description_check" CHECK ("personas"."description" is null or length(trim("personas"."description")) > 0),
	CONSTRAINT "personas_ready_has_persona" CHECK ("personas"."status" <> 'ready' or ("personas"."persona" is not null and "personas"."description" is not null)),
	CONSTRAINT "personas_failed_has_error" CHECK ("personas"."status" <> 'failed' or ("personas"."error_kind" is not null and "personas"."failed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personas" ADD CONSTRAINT "personas_template_id_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."templates"("id") ON DELETE set null ON UPDATE no action;