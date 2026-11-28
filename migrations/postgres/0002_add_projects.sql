CREATE TABLE "plainwrite"."member" (
	"project_id" text NOT NULL,
	"person_id" text NOT NULL,
	"role" text NOT NULL,
	"added_by" text,
	"added_at" bigint NOT NULL,
	CONSTRAINT "member_pk" PRIMARY KEY("project_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "plainwrite"."project" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_id" text NOT NULL,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "member_person_id_idx" ON "plainwrite"."member" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "project_owner_id_idx" ON "plainwrite"."project" USING btree ("owner_id");