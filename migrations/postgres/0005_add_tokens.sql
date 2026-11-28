CREATE TABLE "plainwrite"."github_token" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"person_id" text NOT NULL,
	"secret" text NOT NULL,
	"kind" text NOT NULL,
	"login" text NOT NULL,
	"github_id" bigint NOT NULL,
	"last4" text NOT NULL,
	"expires_at" bigint,
	"state" text NOT NULL,
	"checked_at" bigint NOT NULL,
	"last_used_at" bigint,
	"warned_week_at" bigint,
	"warned_day_at" bigint,
	"refused_told_at" bigint,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plainwrite"."notice" (
	"id" text PRIMARY KEY NOT NULL,
	"person_id" text NOT NULL,
	"project_id" text,
	"kind" text NOT NULL,
	"created_at" bigint NOT NULL,
	"read_at" bigint
);
--> statement-breakpoint
ALTER TABLE "plainwrite"."project" ADD COLUMN "provider" text;--> statement-breakpoint
ALTER TABLE "plainwrite"."project" ADD COLUMN "repo_owner" text;--> statement-breakpoint
ALTER TABLE "plainwrite"."project" ADD COLUMN "repo_name" text;--> statement-breakpoint
ALTER TABLE "plainwrite"."project" ADD COLUMN "branch" text;--> statement-breakpoint
CREATE UNIQUE INDEX "github_token_member_idx" ON "plainwrite"."github_token" USING btree ("project_id","person_id");--> statement-breakpoint
CREATE INDEX "github_token_expires_idx" ON "plainwrite"."github_token" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "notice_person_idx" ON "plainwrite"."notice" USING btree ("person_id","created_at");