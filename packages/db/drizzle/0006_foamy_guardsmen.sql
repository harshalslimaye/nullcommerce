CREATE TABLE "locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"country_id" uuid NOT NULL,
	"city" text NOT NULL,
	"region" text,
	"postal_code" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "locations_country_postal_code_key" UNIQUE("country_id","postal_code"),
	CONSTRAINT "locations_city_check" CHECK (length(trim("locations"."city")) > 0),
	CONSTRAINT "locations_region_check" CHECK ("locations"."region" is null or length(trim("locations"."region")) > 0),
	CONSTRAINT "locations_postal_code_check" CHECK (length(trim("locations"."postal_code")) > 0),
	CONSTRAINT "locations_source_check" CHECK (length(trim("locations"."source")) > 0)
);
--> statement-breakpoint
ALTER TABLE "locations" ADD CONSTRAINT "locations_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE cascade ON UPDATE no action;