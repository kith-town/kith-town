-- Everybody is keyed by a permanent id (#360): their sign-in account's, or a new one that becomes
-- it when they sign in. Nothing here names a person by their Discord id any more, but
-- `users.discord_user_id`. One transaction: a statement that fails leaves everything as it was.
PRAGMA defer_foreign_keys = on;--> statement-breakpoint
-- Only the release before `discord_user_id` needed these.
DROP TRIGGER `users_discord_user_id_added`;--> statement-breakpoint
DROP TRIGGER `users_discord_user_id_attached`;--> statement-breakpoint
-- A game site's GM who never opened Kith has no row, and `gm_user_id` no foreign key to ask for
-- one. Nobody else: what outlived somebody who deleted their data stays under their Discord id,
-- theirs again if they return (`newPerson`).
INSERT INTO `users` (`discord_id`, `discord_user_id`, `feed_token`)
SELECT `id`, `id`, lower(hex(randomblob(16))) FROM (SELECT DISTINCT `gm_user_id` AS `id` FROM `site_backports`) `named`
WHERE `id` <> '' AND `id` NOT GLOB '*[^0-9]*'
  AND NOT EXISTS (SELECT 1 FROM `users` WHERE `users`.`discord_id` = `named`.`id` OR `users`.`discord_user_id` = `named`.`id`)
  AND `id` NOT IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
-- The same for one signed up by email or Google, as their first visit makes them (`WELCOME`).
INSERT INTO `users` (`discord_id`, `global_name`, `feed_token`, `dm_state`, `bot`)
SELECT 'account:' || `account_id`, `name`, lower(hex(randomblob(16))), 'closed', 0 FROM `sign_in_accounts`
WHERE 'account:' || `account_id` IN (SELECT `gm_user_id` FROM `site_backports`)
  AND (`password_email` IS NULL OR `email_verified_at` IS NOT NULL)
  AND 'account:' || `account_id` NOT IN (SELECT `discord_id` FROM `users`)
  AND 'account:' || `account_id` NOT IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
-- Who everybody becomes: the account they sign in with, else a new id. Kept, so a job or a button
-- on a Discord post that names the old one still finds them (`currentPerson`).
INSERT OR REPLACE INTO `person_ids` (`old_id`, `user_id`)
SELECT `discord_id`, CASE WHEN `discord_id` GLOB 'account:*' THEN substr(`discord_id`, 9)
  ELSE coalesce(
    (SELECT `account_id` FROM `sign_in_accounts` WHERE `sign_in_accounts`.`discord_id` = `users`.`discord_user_id`),
    (SELECT `account_id` FROM `sign_in_accounts` WHERE `linked_discord_id` = `users`.`discord_user_id`),
    lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (random() & 3), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6)))) END
FROM `users`
WHERE `discord_id` GLOB 'account:*' OR `discord_id` NOT GLOB '*[^0-9]*';--> statement-breakpoint
-- A Discord somebody attached is named by its own id where a game site made the table.
INSERT OR IGNORE INTO `person_ids` (`old_id`, `user_id`)
SELECT `users`.`discord_user_id`, `now`.`user_id` FROM `users`
JOIN `person_ids` `now` ON `now`.`old_id` = `users`.`discord_id`
WHERE `users`.`discord_user_id` IS NOT NULL;--> statement-breakpoint
-- Whoever was merged into somebody before is who that person is now.
UPDATE `person_ids` SET `user_id` = (SELECT `now`.`user_id` FROM `person_ids` `now` WHERE `now`.`old_id` = `person_ids`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `users` SET `discord_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `users`.`discord_id`)
WHERE `discord_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
-- Every column that names a person: `PERSON_COLUMNS` (`src/people-move.ts`).
UPDATE `attendance` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `attendance`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `campaign_members` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `campaign_members`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `signups` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `signups`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `session_logs` SET `author` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `session_logs`.`author`)
WHERE `author` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `server_requests` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `server_requests`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `server_requests` SET `decided_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `server_requests`.`decided_by`)
WHERE `decided_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `interest_claims` SET `confirmed_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `interest_claims`.`confirmed_by`)
WHERE `confirmed_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `funnel_events` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `funnel_events`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `audit_log` SET `actor_user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `audit_log`.`actor_user_id`)
WHERE `actor_user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `game_days` SET `host_user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `game_days`.`host_user_id`)
WHERE `host_user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `date_polls` SET `opened_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `date_polls`.`opened_by`)
WHERE `opened_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `poll_responses` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `poll_responses`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `pages` SET `updated_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `pages`.`updated_by`)
WHERE `updated_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `stop_signs` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `stop_signs`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `suggestions` SET `author_user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `suggestions`.`author_user_id`)
WHERE `author_user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `api_tokens` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `api_tokens`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `discord_tokens` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `discord_tokens`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
-- Somebody merged can have two rows for one circle: the first stands.
UPDATE OR IGNORE `circle_visits` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `circle_visits`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
DELETE FROM `circle_visits` WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE OR IGNORE `circle_organisers` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `circle_organisers`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
DELETE FROM `circle_organisers` WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `circle_organisers` SET `added_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `circle_organisers`.`added_by`)
WHERE `added_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `circles` SET `owner_user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `circles`.`owner_user_id`)
WHERE `owner_user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `surveys` SET `created_by` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `surveys`.`created_by`)
WHERE `created_by` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `survey_answers` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `survey_answers`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `site_backports` SET `gm_user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `site_backports`.`gm_user_id`)
WHERE `gm_user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `feedback` SET `sender` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `feedback`.`sender`)
WHERE `sender` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
UPDATE `feed_aliases` SET `user_id` = (SELECT `user_id` FROM `person_ids` WHERE `old_id` = `feed_aliases`.`user_id`)
WHERE `user_id` IN (SELECT `old_id` FROM `person_ids`);--> statement-breakpoint
-- Ids kept inside text, as `renamePerson` writes them.
UPDATE `circle_settings` SET `value` = '"' || `person_ids`.`user_id` || '"' FROM `person_ids`
WHERE `key` = 'discord.admin_user_id' AND `value` = '"' || `person_ids`.`old_id` || '"';--> statement-breakpoint
UPDATE `audit_log` SET `target_id` = `person_ids`.`user_id` FROM `person_ids`
WHERE `target_id` = `person_ids`.`old_id`;--> statement-breakpoint
-- Twice: an update takes one id a time, and a row can name two people. Somebody merged can have
-- been sent, or signed up for, one thing under both ids: the ledger's second line then keeps its own.
UPDATE `audit_log` SET `detail` = replace(`detail`, '"' || `old_id` || '"', '"' || `user_id` || '"') FROM `person_ids`
WHERE instr(`detail`, '"' || `old_id` || '"') > 0;--> statement-breakpoint
UPDATE `jobs` SET `payload` = replace(`payload`, '"' || `old_id` || '"', '"' || `user_id` || '"') FROM `person_ids`
WHERE instr(`payload`, '"' || `old_id` || '"') > 0;--> statement-breakpoint
UPDATE OR IGNORE `publications` SET `id` = trim(replace(replace(':' || `publications`.`id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':'),
  `target_id` = trim(replace(replace(':' || `target_id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':')
FROM `person_ids` WHERE instr(`publications`.`id` || ':', ':' || `old_id` || ':') > 0 OR instr(`publications`.`id`, ':' || `old_id` || '.') > 0;--> statement-breakpoint
-- A job still to run keeps its id: the queue holds it by that name.
UPDATE OR IGNORE `jobs` SET `id` = trim(replace(replace(':' || `jobs`.`id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':'),
  `idempotency_key` = trim(replace(replace(':' || `idempotency_key` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':')
FROM `person_ids` WHERE `state` NOT IN ('pending', 'claimed')
  AND (instr(`jobs`.`id` || ':', ':' || `old_id` || ':') > 0 OR instr(`jobs`.`id`, ':' || `old_id` || '.') > 0);--> statement-breakpoint
UPDATE `audit_log` SET `detail` = replace(`detail`, '"' || `old_id` || '"', '"' || `user_id` || '"') FROM `person_ids`
WHERE instr(`detail`, '"' || `old_id` || '"') > 0;--> statement-breakpoint
UPDATE `jobs` SET `payload` = replace(`payload`, '"' || `old_id` || '"', '"' || `user_id` || '"') FROM `person_ids`
WHERE instr(`payload`, '"' || `old_id` || '"') > 0;--> statement-breakpoint
UPDATE OR IGNORE `publications` SET `id` = trim(replace(replace(':' || `publications`.`id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':'),
  `target_id` = trim(replace(replace(':' || `target_id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':')
FROM `person_ids` WHERE instr(`publications`.`id` || ':', ':' || `old_id` || ':') > 0 OR instr(`publications`.`id`, ':' || `old_id` || '.') > 0;--> statement-breakpoint
UPDATE OR IGNORE `jobs` SET `id` = trim(replace(replace(':' || `jobs`.`id` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':'),
  `idempotency_key` = trim(replace(replace(':' || `idempotency_key` || ':', ':' || `old_id` || ':', ':' || `user_id` || ':'), ':' || `old_id` || '.', ':' || `user_id` || '.'), ':')
FROM `person_ids` WHERE `state` NOT IN ('pending', 'claimed')
  AND (instr(`jobs`.`id` || ':', ':' || `old_id` || ':') > 0 OR instr(`jobs`.`id`, ':' || `old_id` || '.') > 0);
