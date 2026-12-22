CREATE TABLE `site_stops` (
	`campaign_id` text NOT NULL,
	`site` text NOT NULL,
	`tried_at` integer NOT NULL,
	`asks` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `site`)
);
--> statement-breakpoint
ALTER TABLE `stop_signs` ADD `lifted_at` integer;--> statement-breakpoint
-- Pressed before a sign could be taken down: none of those is still up.
UPDATE `stop_signs` SET `lifted_at` = `created_at`;
