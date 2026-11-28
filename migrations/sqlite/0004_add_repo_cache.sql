CREATE TABLE `repo_cache` (
	`project_id` text NOT NULL,
	`kind` text NOT NULL,
	`sha` text NOT NULL,
	`value` text NOT NULL,
	`read_at` integer NOT NULL,
	PRIMARY KEY(`project_id`, `kind`, `sha`)
);
--> statement-breakpoint
CREATE INDEX `repo_cache_read_at_idx` ON `repo_cache` (`read_at`);