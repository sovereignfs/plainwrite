CREATE TABLE `github_token` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`person_id` text NOT NULL,
	`secret` text NOT NULL,
	`kind` text NOT NULL,
	`login` text NOT NULL,
	`github_id` integer NOT NULL,
	`last4` text NOT NULL,
	`expires_at` integer,
	`state` text NOT NULL,
	`checked_at` integer NOT NULL,
	`last_used_at` integer,
	`warned_week_at` integer,
	`warned_day_at` integer,
	`refused_told_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `github_token_member_idx` ON `github_token` (`project_id`,`person_id`);--> statement-breakpoint
CREATE INDEX `github_token_expires_idx` ON `github_token` (`expires_at`);--> statement-breakpoint
CREATE TABLE `notice` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`project_id` text,
	`kind` text NOT NULL,
	`created_at` integer NOT NULL,
	`read_at` integer
);
--> statement-breakpoint
CREATE INDEX `notice_person_idx` ON `notice` (`person_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `project` ADD `provider` text;--> statement-breakpoint
ALTER TABLE `project` ADD `repo_owner` text;--> statement-breakpoint
ALTER TABLE `project` ADD `repo_name` text;--> statement-breakpoint
ALTER TABLE `project` ADD `branch` text;