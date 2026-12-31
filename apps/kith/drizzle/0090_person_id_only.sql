-- contract: the Worker in production reads `person_id` and names neither column when it writes (0089,
-- live since 2026-12-27), so it runs on this schema too, before and after a rollback.
--
-- `person_id` takes the column's place: the second name 0089 gave it goes, and the key itself is
-- renamed. In place, by hand: a rebuild of `users` on D1 deletes every row that cascades from it.
DROP INDEX `users_by_person_id`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `person_id`;--> statement-breakpoint
ALTER TABLE `users` RENAME COLUMN `discord_id` TO `person_id`;
