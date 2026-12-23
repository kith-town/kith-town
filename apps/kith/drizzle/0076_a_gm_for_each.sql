-- A campaign made before its maker was seated as its GM may have none. Its circle's owner is who could run
-- it all along, and who was asked when a session was on hold: they are its GM now. One who plays in it stays
-- a player. Left alone: one whose circle's Settings name another admin to ask, and one a game site's GM is
-- still to claim.
INSERT INTO `campaign_members` (`campaign_id`, `user_id`, `role`)
SELECT c.`id`, u.`discord_id`, 'gm'
  FROM `campaigns` c
  JOIN `circles` o ON o.`id` = coalesce(c.`circle_id`, 'kith')
  JOIN `users` u ON u.`discord_id` = o.`owner_user_id`
  WHERE c.`kind` = 'run' AND c.`state` <> 'CONCLUDED'
    AND u.`off_at` IS NULL AND coalesce(u.`bot`, 0) = 0
    AND NOT EXISTS (SELECT 1 FROM `campaign_members` m JOIN `users` g ON g.`discord_id` = m.`user_id`
      WHERE m.`campaign_id` = c.`id` AND m.`role` = 'gm' AND m.`ghost` = 0
        AND g.`off_at` IS NULL AND coalesce(g.`bot`, 0) = 0)
    AND NOT EXISTS (SELECT 1 FROM `signups` s
      WHERE s.`target_type` = 'campaign_forming' AND s.`target_id` = c.`id`
        AND s.`user_id` = u.`discord_id` AND s.`state` IN ('in', 'waitlisted'))
    AND NOT EXISTS (SELECT 1 FROM `circle_settings` a JOIN `users` w ON w.`discord_id` = json_extract(a.`value`, '$')
      WHERE a.`circle_id` = o.`id` AND a.`key` = 'discord.admin_user_id'
        AND w.`discord_id` <> u.`discord_id` AND w.`off_at` IS NULL)
    AND NOT EXISTS (SELECT 1 FROM `site_backports` b
      WHERE b.`campaign_id` = c.`id` AND b.`state` = 'waiting')
  ON CONFLICT (`campaign_id`, `user_id`) DO NOTHING;
