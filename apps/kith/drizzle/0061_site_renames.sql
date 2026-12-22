CREATE TABLE `site_renames` (
	`campaign_id` text NOT NULL,
	`site` text NOT NULL,
	`name` text NOT NULL,
	`tried_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`campaign_id`, `site`)
);
