CREATE TABLE `seat_asks` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`asked_at` integer NOT NULL,
	PRIMARY KEY(`campaign_id`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `site_seats` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`site` text NOT NULL,
	PRIMARY KEY(`campaign_id`, `user_id`, `site`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
