ALTER TABLE `stop_signs` ADD `gm_user_id` text REFERENCES users(discord_id) ON DELETE SET NULL;--> statement-breakpoint
-- Presses from before this: the GM they were promised would know, as pressStopSign picks one.
UPDATE `stop_signs` SET `gm_user_id` = (
  SELECT m.user_id FROM campaign_members m JOIN users u ON u.discord_id = m.user_id
  WHERE m.campaign_id = stop_signs.game_id AND m.role = 'gm' AND m.user_id <> stop_signs.user_id
    AND m.joined_at <= stop_signs.created_at AND u.off_at IS NULL AND COALESCE(u.bot, 0) = 0
  ORDER BY m.joined_at LIMIT 1
) WHERE `game_kind` = 'campaign';
