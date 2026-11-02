CREATE TABLE "countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"iso" text NOT NULL,
	"payment_methods_basis" text NOT NULL,
	CONSTRAINT "countries_iso_key" UNIQUE("iso"),
	CONSTRAINT "countries_iso_check" CHECK ("countries"."iso" ~ '^[A-Z]{2}$'),
	CONSTRAINT "countries_name_check" CHECK (length(trim("countries"."name")) > 0),
	CONSTRAINT "countries_payment_methods_basis_check" CHECK ("countries"."payment_methods_basis" in ('specific', 'generic_fallback', 'none'))
);
--> statement-breakpoint
CREATE TABLE "payment_methods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_id" uuid NOT NULL,
	"code" text NOT NULL,
	"type" text NOT NULL,
	"label" text NOT NULL,
	"branded" boolean NOT NULL,
	"position" integer NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "payment_methods_country_code_key" UNIQUE("country_id","code"),
	CONSTRAINT "payment_methods_country_position_key" UNIQUE("country_id","position"),
	CONSTRAINT "payment_methods_code_check" CHECK ("payment_methods"."code" ~ '^[a-z0-9]+(_[a-z0-9]+)*$'),
	CONSTRAINT "payment_methods_type_check" CHECK ("payment_methods"."type" in ('card', 'realtime_bank', 'wallet', 'bank_transfer', 'net_banking', 'cash_on_delivery', 'bnpl', 'cash_voucher', 'invoice', 'bank_debit')),
	CONSTRAINT "payment_methods_label_check" CHECK (length(trim("payment_methods"."label")) > 0),
	CONSTRAINT "payment_methods_position_check" CHECK ("payment_methods"."position" >= 1),
	CONSTRAINT "payment_methods_source_check" CHECK (length(trim("payment_methods"."source")) > 0)
);
--> statement-breakpoint
ALTER TABLE "payment_methods" ADD CONSTRAINT "payment_methods_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE cascade ON UPDATE no action;