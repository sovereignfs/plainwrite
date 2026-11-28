CREATE TABLE "plainwrite"."repo_cache" (
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"sha" text NOT NULL,
	"value" text NOT NULL,
	"read_at" bigint NOT NULL,
	CONSTRAINT "repo_cache_pk" PRIMARY KEY("project_id","kind","sha")
);
--> statement-breakpoint
CREATE INDEX "repo_cache_read_at_idx" ON "plainwrite"."repo_cache" USING btree ("read_at");