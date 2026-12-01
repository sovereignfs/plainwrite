CREATE TABLE "plainwrite"."publish" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"commit_sha" text NOT NULL,
	"published_by" text NOT NULL,
	"token_id" text,
	"paths" text NOT NULL,
	"message" text NOT NULL,
	"state" text DEFAULT 'published' NOT NULL,
	"error" text,
	"created_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX "publish_project_idx" ON "plainwrite"."publish" USING btree ("project_id","created_at");