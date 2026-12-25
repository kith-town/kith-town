ALTER TABLE `campaigns` ADD `characters_kept_at` integer;--> statement-breakpoint
ALTER TABLE `wiki_pages` ADD `character_site` text;--> statement-breakpoint
UPDATE `campaigns` SET `characters_kept_at` = unixepoch() WHERE `state` = 'CONCLUDED';