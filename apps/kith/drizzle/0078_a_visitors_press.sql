ALTER TABLE `stop_signs` ADD `visitor` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `stop_signs` ADD `quiet` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `stop_signs_visitor_idx` ON `stop_signs` (`game_id`,`user_id`) WHERE visitor = 1 AND lifted_at IS NULL;