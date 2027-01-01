CREATE TABLE `unread_recaps` (
	`log_id` integer NOT NULL,
	`user_id` text NOT NULL,
	PRIMARY KEY(`log_id`, `user_id`),
	FOREIGN KEY (`log_id`) REFERENCES `session_logs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`person_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `unread_recaps_user` ON `unread_recaps` (`user_id`);