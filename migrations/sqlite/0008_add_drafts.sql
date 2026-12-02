CREATE TABLE `draft` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`collection` text NOT NULL,
	`path` text,
	`new_path` text,
	`kind` text NOT NULL,
	`base_sha` text,
	`fields` text NOT NULL,
	`body` text,
	`format` text,
	`ready` integer DEFAULT 0 NOT NULL,
	`version` integer NOT NULL,
	`created_by` text NOT NULL,
	`updated_by` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `draft_entry_idx` ON `draft` (`project_id`,`collection`,`path`);--> statement-breakpoint
CREATE INDEX `draft_project_idx` ON `draft` (`project_id`,`updated_at`);