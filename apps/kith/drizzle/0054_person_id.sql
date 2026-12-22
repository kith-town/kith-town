-- Who a person is on Discord, apart from the key their rows hang on (#360): null for somebody
-- signed up by email or Google (`account:<id>`). Only adds, so the release before still runs.
ALTER TABLE `users` ADD `discord_user_id` text;--> statement-breakpoint
UPDATE `users` SET `discord_user_id` = `discord_id` WHERE `discord_id` NOT GLOB '*[^0-9]*';--> statement-breakpoint
CREATE UNIQUE INDEX `users_discord_user_id_unique` ON `users` (`discord_user_id`);--> statement-breakpoint
-- The release before knows only the key, which is a Discord id there. Until it can no longer be
-- rolled back to, whoever it adds, or attaches a Discord to, gets theirs here.
CREATE TRIGGER `users_discord_user_id_added` AFTER INSERT ON `users`
WHEN NEW.`discord_user_id` IS NULL AND NEW.`discord_id` NOT GLOB '*[^0-9]*'
BEGIN
  UPDATE `users` SET `discord_user_id` = NEW.`discord_id` WHERE `discord_id` = NEW.`discord_id`;
END;--> statement-breakpoint
CREATE TRIGGER `users_discord_user_id_attached` AFTER UPDATE OF `discord_id` ON `users`
WHEN NEW.`discord_user_id` IS NULL AND NEW.`discord_id` NOT GLOB '*[^0-9]*'
BEGIN
  UPDATE `users` SET `discord_user_id` = NEW.`discord_id` WHERE `discord_id` = NEW.`discord_id`;
END;
