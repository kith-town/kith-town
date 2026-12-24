CREATE TABLE `site_links` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`site` text NOT NULL,
	`site_campaign_id` text NOT NULL,
	`gm_user_id` text,
	`takes` integer,
	`number` integer NOT NULL,
	`confirmed` integer DEFAULT 0 NOT NULL,
	`tried` integer DEFAULT 0 NOT NULL,
	`tried_at` integer DEFAULT 0 NOT NULL,
	`fails` integer DEFAULT 0 NOT NULL,
	`linked_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`gm_user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `site_links_campaign_idx` ON `site_links` (`campaign_id`,`site`);--> statement-breakpoint
CREATE UNIQUE INDEX `site_links_site_idx` ON `site_links` (`site`,`site_campaign_id`);--> statement-breakpoint
-- Whatever a site's copy of a campaign says (`src/campaign-copy.ts`) raises that copy's number in the
-- write that changes it: never to a number a site may have had before a restore of this database.
CREATE TRIGGER `site_links_campaign` AFTER UPDATE OF `name`, `state`, `off_at`, `discord_channel_id`, `circle_id` ON `campaigns`
WHEN NEW.`name` IS NOT OLD.`name` OR NEW.`state` IS NOT OLD.`state` OR NEW.`off_at` IS NOT OLD.`off_at`
  OR NEW.`discord_channel_id` IS NOT OLD.`discord_channel_id` OR NEW.`circle_id` IS NOT OLD.`circle_id`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_server` AFTER UPDATE OF `guild_id`, `owner_user_id` ON `circles`
WHEN NEW.`guild_id` IS NOT OLD.`guild_id` OR NEW.`owner_user_id` IS NOT OLD.`owner_user_id`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` IN (SELECT `id` FROM `campaigns` WHERE coalesce(`circle_id`, 'kith') = NEW.`id`);
END;--> statement-breakpoint
CREATE TRIGGER `site_links_member_added` AFTER INSERT ON `campaign_members`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`campaign_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_member_changed` AFTER UPDATE OF `campaign_id`, `user_id`, `role`, `ghost` ON `campaign_members`
WHEN NEW.`campaign_id` IS NOT OLD.`campaign_id` OR NEW.`user_id` IS NOT OLD.`user_id`
  OR NEW.`role` IS NOT OLD.`role` OR NEW.`ghost` IS NOT OLD.`ghost`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` IN (NEW.`campaign_id`, OLD.`campaign_id`);
END;--> statement-breakpoint
CREATE TRIGGER `site_links_member_removed` AFTER DELETE ON `campaign_members`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = OLD.`campaign_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_signup_added` AFTER INSERT ON `signups`
WHEN NEW.`target_type` = 'campaign_forming' AND NEW.`state` = 'in'
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`target_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_signup_changed` AFTER UPDATE OF `state`, `user_id` ON `signups`
WHEN NEW.`target_type` = 'campaign_forming' AND 'in' IN (NEW.`state`, OLD.`state`)
  AND (NEW.`state` IS NOT OLD.`state` OR NEW.`user_id` IS NOT OLD.`user_id`)
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`target_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_signup_removed` AFTER DELETE ON `signups`
WHEN OLD.`target_type` = 'campaign_forming' AND OLD.`state` = 'in'
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = OLD.`target_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_invite_added` AFTER INSERT ON `campaign_invites`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`campaign_id`;
END;--> statement-breakpoint
CREATE TRIGGER `site_links_invite_revoked` AFTER UPDATE OF `revoked_at` ON `campaign_invites`
WHEN NEW.`revoked_at` IS NOT OLD.`revoked_at`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `campaign_id` = NEW.`campaign_id`;
END;--> statement-breakpoint
-- How somebody is named and shown.
CREATE TRIGGER `site_links_person` AFTER UPDATE OF `username`, `global_name`, `avatar`, `discord_user_id`, `off_at` ON `users`
WHEN NEW.`username` IS NOT OLD.`username` OR NEW.`global_name` IS NOT OLD.`global_name` OR NEW.`avatar` IS NOT OLD.`avatar`
  OR NEW.`discord_user_id` IS NOT OLD.`discord_user_id` OR NEW.`off_at` IS NOT OLD.`off_at`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `gm_user_id` = NEW.`discord_id` OR `campaign_id` IN (
    SELECT `campaign_id` FROM `campaign_members` WHERE `user_id` = NEW.`discord_id`
    UNION SELECT `target_id` FROM `signups` WHERE `target_type` = 'campaign_forming' AND `state` = 'in' AND `user_id` = NEW.`discord_id`);
END;--> statement-breakpoint
-- The Kith account a site knows them by.
CREATE TRIGGER `site_links_account_added` AFTER INSERT ON `sign_in_accounts`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `gm_user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`)) OR `campaign_id` IN (
    SELECT `campaign_id` FROM `campaign_members` WHERE `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`))
    UNION SELECT `target_id` FROM `signups` WHERE `target_type` = 'campaign_forming' AND `state` = 'in' AND `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`)));
END;--> statement-breakpoint
CREATE TRIGGER `site_links_account_changed` AFTER UPDATE OF `discord_id`, `linked_discord_id` ON `sign_in_accounts`
WHEN NEW.`discord_id` IS NOT OLD.`discord_id` OR NEW.`linked_discord_id` IS NOT OLD.`linked_discord_id`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `gm_user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`, OLD.`discord_id`, OLD.`linked_discord_id`)) OR `campaign_id` IN (
    SELECT `campaign_id` FROM `campaign_members` WHERE `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`, OLD.`discord_id`, OLD.`linked_discord_id`))
    UNION SELECT `target_id` FROM `signups` WHERE `target_type` = 'campaign_forming' AND `state` = 'in' AND `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = NEW.`account_id` OR `discord_user_id` IN (NEW.`discord_id`, NEW.`linked_discord_id`, OLD.`discord_id`, OLD.`linked_discord_id`)));
END;--> statement-breakpoint
CREATE TRIGGER `site_links_account_removed` AFTER DELETE ON `sign_in_accounts`
BEGIN
  UPDATE `site_links` SET `number` = max(`number` + 1, cast(unixepoch('subsec') * 1000 AS integer))
  WHERE `gm_user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = OLD.`account_id` OR `discord_user_id` IN (OLD.`discord_id`, OLD.`linked_discord_id`)) OR `campaign_id` IN (
    SELECT `campaign_id` FROM `campaign_members` WHERE `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = OLD.`account_id` OR `discord_user_id` IN (OLD.`discord_id`, OLD.`linked_discord_id`))
    UNION SELECT `target_id` FROM `signups` WHERE `target_type` = 'campaign_forming' AND `state` = 'in' AND `user_id` IN (SELECT `discord_id` FROM `users`
      WHERE `discord_id` = OLD.`account_id` OR `discord_user_id` IN (OLD.`discord_id`, OLD.`linked_discord_id`)));
END;
