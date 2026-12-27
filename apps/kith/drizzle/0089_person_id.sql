-- `users.discord_id` has held a person's own id, not a Discord one, since 0057. It gets its real
-- name beside the old: the Worker reads `person_id`, and writes without naming either (`newUser`).
-- The old name goes once no Worker in production reads it. By hand: drizzle-kit knows of the new
-- name alone, so that nothing it generates meanwhile rebuilds `users`.
ALTER TABLE `users` ADD COLUMN `person_id` text GENERATED ALWAYS AS (`discord_id`) VIRTUAL;--> statement-breakpoint
-- Every page finds people by it, as the key's own index did for the old name. Goes with the old name.
CREATE UNIQUE INDEX `users_by_person_id` ON `users` (`person_id`);
