CREATE TABLE "templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"age" integer NOT NULL,
	"gender" text NOT NULL,
	"occupation" text,
	"marital_status" text NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"income_level" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "templates_age_check" CHECK ("templates"."age" >= 18),
	CONSTRAINT "templates_children_check" CHECK ("templates"."children" >= 0),
	CONSTRAINT "templates_gender_check" CHECK ("templates"."gender" in ('female', 'male')),
	CONSTRAINT "templates_marital_status_check" CHECK ("templates"."marital_status" in ('married', 'separated', 'divorced', 'widowed', 'never_married')),
	CONSTRAINT "templates_income_level_check" CHECK ("templates"."income_level" in ('low', 'lower_middle', 'middle', 'upper_middle', 'high')),
	CONSTRAINT "templates_source_check" CHECK (length(trim("templates"."source")) > 0),
	CONSTRAINT "templates_occupation_check" CHECK ("templates"."occupation" is null or (length(trim("templates"."occupation")) > 0 and "templates"."occupation" <> 'none'))
);
