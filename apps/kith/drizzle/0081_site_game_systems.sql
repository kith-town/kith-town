-- A campaign linked to a game site plays that site's game (src/site-linking.ts names it from now
-- on). Only where its GM has said nothing, and never over a catalog game's entry of the same address.
WITH `linked` AS (
  SELECT c.`id`, c.`circle_id`, c.`name`,
    CASE min(l.`site`) WHEN 'salvageunion' THEN 'Salvage Union' WHEN 'duality-town' THEN 'Daggerheart' END AS `system`
  FROM `site_links` l JOIN `campaigns` c ON c.`id` = l.`campaign_id`
  WHERE c.`game_id` IS NULL
  GROUP BY c.`id`
  -- On both sites, which it plays is its GM's to say.
  HAVING count(DISTINCT l.`site`) = 1
)
INSERT INTO `words` (`collection`, `slug`, `circle_id`, `data`)
SELECT 'games', `id`, coalesce(`circle_id`, 'kith'),
  json_object('title', `name`, 'category', 'campaign', 'system', `system`)
FROM `linked` WHERE `system` IS NOT NULL
ON CONFLICT (`collection`, `slug`) DO UPDATE
SET `data` = json_set(`data`, '$.system', json_extract(excluded.`data`, '$.system')), `updated_at` = unixepoch()
WHERE coalesce(trim(json_extract(`data`, '$.system')), '') = ''
  AND (json_extract(`data`, '$.kith') IS 'table' OR json_extract(`data`, '$.category') IS 'campaign');
