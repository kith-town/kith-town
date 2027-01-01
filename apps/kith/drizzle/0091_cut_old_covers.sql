-- The covers and logos uploaded before Kith.town cut each image at upload have no cut for a card, a
-- link preview or an app icon: each is cut once by a job (`src/cms/media-cuts.ts`). An hour from now,
-- when the Worker that knows the job is live, and a minute apart. One that has its cuts is left as it is.
INSERT INTO `jobs` (`id`, `kind`, `payload`, `idempotency_key`, `run_at`)
SELECT 'media.cuts:' || `key`, 'media.cuts', json_object('key', `key`), 'media.cuts:' || `key`,
  unixepoch() + 3600 + 60 * row_number() OVER (ORDER BY `key`)
FROM (
  SELECT DISTINCT substr(d.`value`, 8) AS `key`
  FROM `words` w, json_each(w.`data`) d
  WHERE w.`collection` = 'games' AND d.`key` IN ('hero', 'cover') AND d.`value` LIKE '/media/%'
)
WHERE true
ON CONFLICT DO NOTHING;
