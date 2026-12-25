CREATE TABLE `person_availability` (
	`user_id` text PRIMARY KEY NOT NULL,
	`days` text DEFAULT '[]' NOT NULL,
	`away` text DEFAULT '[]' NOT NULL,
	`timezone` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
