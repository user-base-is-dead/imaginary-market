CREATE TABLE "visits" (
	"visitor" text NOT NULL,
	"hour" timestamp with time zone NOT NULL,
	CONSTRAINT "visits_visitor_hour_pk" PRIMARY KEY("visitor","hour")
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "currency" text DEFAULT 'INR' NOT NULL;--> statement-breakpoint
CREATE INDEX "visits_hour_idx" ON "visits" USING btree ("hour");