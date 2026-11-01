CREATE TABLE "reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"text" text NOT NULL,
	"category" text,
	"sentiment" text NOT NULL,
	"source" text NOT NULL,
	CONSTRAINT "reviews_text_check" CHECK (length(trim("reviews"."text")) > 0 and length("reviews"."text") <= 2000),
	CONSTRAINT "reviews_category_check" CHECK ("reviews"."category" is null or "reviews"."category" ~ '^[a-z]+(_[a-z]+)*$'),
	CONSTRAINT "reviews_sentiment_check" CHECK ("reviews"."sentiment" in ('negative', 'neutral', 'positive')),
	CONSTRAINT "reviews_source_check" CHECK (length(trim("reviews"."source")) > 0)
);
--> statement-breakpoint
CREATE INDEX "reviews_sentiment_category_idx" ON "reviews" USING btree ("sentiment","category");