CREATE TABLE `site_gone` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`site` text NOT NULL,
	`gone_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `site_shown` (
	`campaign_id` text NOT NULL,
	`site` text NOT NULL,
	`hidden` integer NOT NULL,
	`tried_at` integer NOT NULL,
	`answered` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`campaign_id`, `site`)
);
