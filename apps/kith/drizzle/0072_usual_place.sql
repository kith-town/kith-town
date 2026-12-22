ALTER TABLE `calendar_links` ADD `written` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `usual_place` text;--> statement-breakpoint
-- What Google shows is what each session says, but for those with a write still to go, which will fill it in.
UPDATE `calendar_links` SET `written` = (
  SELECT json_object('startsAt', s.`starts_at`, 'endsAt', s.`ends_at`, 'location', s.`location`)
  FROM `sessions` s WHERE s.`id` = `calendar_links`.`session_id`
) WHERE `fingerprint` IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM `jobs` j
  WHERE j.`id` = 'session.project:' || `calendar_links`.`session_id` AND j.`state` IN ('pending', 'claimed')
);
