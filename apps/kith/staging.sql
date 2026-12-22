-- What staging's database alone has, run after its migrations by `bin/deploy staging` and safe to
-- run again. Every circle there counts as connected to Discord, and so does every campaign in
-- one, so nobody picks a server or a channel: each gets ids of its own, made up, and
-- src/discord/staging.ts posts to the one Staging channel whatever id it is given.
--
-- A game site's "My campaigns" circle (slug `tables-…`) stays without a server, as it is known by
-- (src/site-campaigns.ts): the game site posts for those.

CREATE TRIGGER IF NOT EXISTS staging_circle AFTER INSERT ON circles
WHEN NEW.guild_id IS NULL AND NEW.slug NOT LIKE 'tables-%' BEGIN
  UPDATE circles SET guild_id = '9' || printf('%016d', abs(random()) % 10000000000000000) WHERE id = NEW.id;
  INSERT OR IGNORE INTO circle_settings (circle_id, key, value) VALUES
    (NEW.id, 'discord.scheduling_channel_id', json_quote('9' || printf('%016d', abs(random()) % 10000000000000000))),
    (NEW.id, 'discord.staging_channel_id', json_quote('9' || printf('%016d', abs(random()) % 10000000000000000))),
    (NEW.id, 'discord.approvals_channel_id', json_quote('9' || printf('%016d', abs(random()) % 10000000000000000)));
END;

CREATE TRIGGER IF NOT EXISTS staging_campaign AFTER INSERT ON campaigns
WHEN NEW.discord_channel_id IS NULL
  AND EXISTS (SELECT 1 FROM circles WHERE id = NEW.circle_id AND guild_id IS NOT NULL) BEGIN
  UPDATE campaigns SET discord_channel_id = '9' || printf('%016d', abs(random()) % 10000000000000000) WHERE id = NEW.id;
END;

-- A campaign moved to another circle has its channel taken off.
CREATE TRIGGER IF NOT EXISTS staging_campaign_moved AFTER UPDATE OF discord_channel_id ON campaigns
WHEN NEW.discord_channel_id IS NULL
  AND EXISTS (SELECT 1 FROM circles WHERE id = NEW.circle_id AND guild_id IS NOT NULL) BEGIN
  UPDATE campaigns SET discord_channel_id = '9' || printf('%016d', abs(random()) % 10000000000000000) WHERE id = NEW.id;
END;

-- The circle the migrations made, before the triggers.
UPDATE circles SET guild_id = '9' || printf('%016d', abs(random()) % 10000000000000000)
WHERE guild_id IS NULL AND slug NOT LIKE 'tables-%';

INSERT OR IGNORE INTO circle_settings (circle_id, key, value)
SELECT circles.id, channel.key, json_quote('9' || printf('%016d', abs(random()) % 10000000000000000))
FROM circles, (
  SELECT 'discord.scheduling_channel_id' AS key
  UNION ALL SELECT 'discord.staging_channel_id'
  UNION ALL SELECT 'discord.approvals_channel_id'
) AS channel
WHERE circles.guild_id IS NOT NULL;
