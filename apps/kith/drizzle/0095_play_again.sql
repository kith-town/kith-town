CREATE TABLE `named_invites` (
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`invited_at` integer NOT NULL,
	`declined_at` integer,
	PRIMARY KEY(`campaign_id`, `user_id`),
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`person_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `named_invites_user` ON `named_invites` (`user_id`);--> statement-breakpoint
CREATE TABLE `played_again` (
	`from_id` text NOT NULL,
	`made_by` text,
	`campaign_id` text PRIMARY KEY NOT NULL,
	FOREIGN KEY (`from_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`made_by`) REFERENCES `users`(`person_id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `played_again_once` ON `played_again` (`from_id`,`made_by`);