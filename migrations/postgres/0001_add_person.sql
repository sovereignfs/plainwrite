CREATE TABLE "plainwrite"."person" (
	"id" text PRIMARY KEY NOT NULL,
	"account_id" text,
	"core_sub" text,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"commit_name" text,
	"commit_email" text,
	"deleted_at" bigint,
	"created_at" bigint NOT NULL,
	"updated_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "person_account_id_idx" ON "plainwrite"."person" USING btree ("account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "person_core_sub_idx" ON "plainwrite"."person" USING btree ("core_sub");