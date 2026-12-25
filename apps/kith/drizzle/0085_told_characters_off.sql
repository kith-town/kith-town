-- Characters a game site told Kith of, on campaigns linked to it that aren't over: Kith asks the site
-- for them each time it shows them (src/site-characters.ts), and showed none of these any more.
-- A GM's, from when they played, is only what is written here, and stays.
UPDATE `campaign_members` SET `character_name` = NULL, `character_sheet_url` = NULL, `character_site` = NULL,
  `character_set_at` = unixepoch()
WHERE `role` = 'player' AND EXISTS (SELECT 1 FROM `site_links` l JOIN `campaigns` c ON c.`id` = l.`campaign_id`
  WHERE c.`id` = `campaign_members`.`campaign_id` AND c.`state` != 'CONCLUDED' AND l.`site` = `campaign_members`.`character_site`);--> statement-breakpoint
UPDATE `signups` SET `character_name` = NULL, `character_sheet_url` = NULL, `character_site` = NULL,
  `character_set_at` = unixepoch()
WHERE EXISTS (SELECT 1 FROM `site_links` l JOIN `campaigns` c ON c.`id` = l.`campaign_id`
  WHERE `signups`.`target_type` = 'campaign_forming' AND c.`id` = `signups`.`target_id` AND c.`state` != 'CONCLUDED' AND l.`site` = `signups`.`character_site`);
