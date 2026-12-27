-- contract: no deployed Worker reads or writes these tables or columns. The code that did went live
-- in production on 2026-12-27 (634d564), and every one of them is empty there and on staging.
--
-- Written by hand. Dropping a table on D1 deletes every row that cascades from it, whatever
-- PRAGMA foreign_keys says, so campaigns and sessions lose their column in place. date_polls.game_id
-- is in a table-level foreign key, which SQLite can't drop, so the polls are copied, children and
-- all, before any old table goes.
CREATE TABLE `__new_date_polls` (
	`id` text PRIMARY KEY NOT NULL,
	`circle_id` text,
	`target_session_id` text,
	`campaign_id` text,
	`win_rule` text DEFAULT 'best_available' NOT NULL,
	`win_threshold` integer,
	`status` text DEFAULT 'open' NOT NULL,
	`opened_by` text,
	`closes_at` integer,
	`discord_channel_id` text,
	`discord_message_id` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`circle_id`) REFERENCES `circles`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target_session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`opened_by`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `__new_poll_dates` (
	`id` text PRIMARY KEY NOT NULL,
	`poll_id` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`outcome` text DEFAULT 'open' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`poll_id`) REFERENCES `__new_date_polls`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "poll_dates_order_ck" CHECK(ends_at > starts_at)
);
--> statement-breakpoint
CREATE TABLE `__new_poll_responses` (
	`poll_date_id` text NOT NULL,
	`user_id` text NOT NULL,
	`available` integer DEFAULT 1 NOT NULL,
	`responded_at` integer DEFAULT (unixepoch()) NOT NULL,
	PRIMARY KEY(`poll_date_id`, `user_id`),
	FOREIGN KEY (`poll_date_id`) REFERENCES `__new_poll_dates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_date_polls` (`id`, `circle_id`, `target_session_id`, `campaign_id`, `win_rule`, `win_threshold`, `status`, `opened_by`, `closes_at`, `discord_channel_id`, `discord_message_id`, `created_at`, `updated_at`)
SELECT `id`, `circle_id`, `target_session_id`, `campaign_id`, `win_rule`, `win_threshold`, `status`, `opened_by`, `closes_at`, `discord_channel_id`, `discord_message_id`, `created_at`, `updated_at` FROM `date_polls`;--> statement-breakpoint
INSERT INTO `__new_poll_dates` (`id`, `poll_id`, `starts_at`, `ends_at`, `outcome`, `created_at`)
SELECT `id`, `poll_id`, `starts_at`, `ends_at`, `outcome`, `created_at` FROM `poll_dates`;--> statement-breakpoint
INSERT INTO `__new_poll_responses` (`poll_date_id`, `user_id`, `available`, `responded_at`)
SELECT `poll_date_id`, `user_id`, `available`, `responded_at` FROM `poll_responses`;--> statement-breakpoint
DROP TABLE `poll_responses`;--> statement-breakpoint
DROP TABLE `poll_dates`;--> statement-breakpoint
DROP TABLE `date_polls`;--> statement-breakpoint
ALTER TABLE `__new_date_polls` RENAME TO `date_polls`;--> statement-breakpoint
ALTER TABLE `__new_poll_dates` RENAME TO `poll_dates`;--> statement-breakpoint
ALTER TABLE `__new_poll_responses` RENAME TO `poll_responses`;--> statement-breakpoint
CREATE UNIQUE INDEX `date_polls_one_open_per_session` ON `date_polls` (`target_session_id`) WHERE status = 'open' AND target_session_id IS NOT NULL;--> statement-breakpoint
CREATE INDEX `date_polls_campaign_idx` ON `date_polls` (`campaign_id`,`status`);--> statement-breakpoint
CREATE INDEX `poll_dates_poll_idx` ON `poll_dates` (`poll_id`,`starts_at`);--> statement-breakpoint
ALTER TABLE `sessions` DROP COLUMN `game_day_id`;--> statement-breakpoint
ALTER TABLE `campaigns` DROP COLUMN `game_id`;--> statement-breakpoint
DROP TABLE `game_days`;--> statement-breakpoint
DROP TABLE `games`;--> statement-breakpoint
DROP TABLE `seat_asks`;--> statement-breakpoint
DROP TABLE `site_seats`;--> statement-breakpoint
DROP TABLE `site_shown`;--> statement-breakpoint
DROP TABLE `site_renames`;--> statement-breakpoint
DROP TABLE `pages`;--> statement-breakpoint
DROP TABLE `api_tokens`;--> statement-breakpoint
DROP TABLE `interest_claims`;--> statement-breakpoint
DROP TABLE `circle_organisers`;--> statement-breakpoint
DROP TABLE `discord_tokens`;
