-- Test campaigns and test circles are over: the ones there were stay hidden, as `staging` kept them.
UPDATE `campaigns` SET `visibility` = 'organisers'
WHERE `staging` = 1 OR `circle_id` IN (SELECT `id` FROM `circles` WHERE `staging` = 1);--> statement-breakpoint
-- What was asked in the test channel, where a circle had picked no approvals channel, is still asked there.
INSERT INTO `circle_settings` (`circle_id`, `key`, `value`)
SELECT s.`circle_id`, 'discord.approvals_channel_id', s.`value` FROM `circle_settings` s
WHERE s.`key` = 'discord.staging_channel_id'
ON CONFLICT DO NOTHING;--> statement-breakpoint
-- A campaign's words as src/cms/game-words.ts writes them: plain strings. The old CMS kept a picture as
-- an object, a sound's link beside its file, and the pitch as rich text, which becomes Markdown here.
UPDATE `words` SET `data` = json_set(`data`, '$.hero', '/media/' || json_extract(`data`, '$.hero.meta.storageKey'))
WHERE `collection` = 'games' AND json_extract(`data`, '$.hero.meta.storageKey') IS NOT NULL;--> statement-breakpoint
UPDATE `words` SET `data` = json_set(`data`, '$.cover', '/media/' || json_extract(`data`, '$.cover.meta.storageKey'))
WHERE `collection` = 'games' AND json_extract(`data`, '$.cover.meta.storageKey') IS NOT NULL;--> statement-breakpoint
UPDATE `words` SET `data` = json_set(`data`, '$.sound', '/media/' || json_extract(`data`, '$.sound.meta.storageKey'))
WHERE `collection` = 'games' AND json_extract(`data`, '$.sound.meta.storageKey') IS NOT NULL;--> statement-breakpoint
UPDATE `words` SET `data` = json_remove(
  json_set(`data`, '$.sound', coalesce(json_extract(`data`, '$.sound'), json_extract(`data`, '$.sound_link'))),
  '$.sound_link')
WHERE `collection` = 'games' AND json_type(`data`, '$.sound_link') IS NOT NULL;--> statement-breakpoint
UPDATE `words` SET `data` = json_set(`data`, '$.pitch', (
  SELECT group_concat(said, char(10, 10)) FROM (
    SELECT (
      SELECT group_concat(piece, '') FROM (
        SELECT CASE coalesce(json_extract(child.value, '$.marks[0]'), '')
          WHEN 'strong' THEN '**' || json_extract(child.value, '$.text') || '**'
          WHEN 'em' THEN '*' || json_extract(child.value, '$.text') || '*'
          WHEN 'code' THEN '`' || json_extract(child.value, '$.text') || '`'
          ELSE json_extract(child.value, '$.text') END AS piece
        FROM json_each(block.value, '$.children') child ORDER BY child.key)
    ) AS said FROM json_each(`words`.`data`, '$.pitch') block ORDER BY block.key)))
WHERE `collection` = 'games' AND json_type(`data`, '$.pitch') = 'array';
