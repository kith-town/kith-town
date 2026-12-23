CREATE TABLE `unread_news` (
	`session_id` text NOT NULL,
	`user_id` text NOT NULL,
	`starts_at` integer NOT NULL,
	`off` integer NOT NULL,
	`moved` integer NOT NULL,
	`resized` integer NOT NULL,
	`placed` integer NOT NULL,
	`at` integer NOT NULL,
	PRIMARY KEY(`session_id`, `user_id`),
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `unread_news_user` ON `unread_news` (`user_id`);