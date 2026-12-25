CREATE TABLE `wiki_edits` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` text NOT NULL,
	`person_id` text,
	`gm_only` integer NOT NULL,
	`notes_changed` integer DEFAULT 0 NOT NULL,
	`title` text NOT NULL,
	`kind` text NOT NULL,
	`summary` text NOT NULL,
	`body` text NOT NULL,
	`gm_notes` text NOT NULL,
	`picture_url` text,
	`at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `wiki_pages`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `wiki_edits_page` ON `wiki_edits` (`page_id`,`id`);--> statement-breakpoint
CREATE TABLE `wiki_pages` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`slug` text NOT NULL,
	`title` text NOT NULL,
	`old_titles` text DEFAULT '[]' NOT NULL,
	`kind` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`gm_notes` text DEFAULT '' NOT NULL,
	`picture_url` text,
	`hidden` integer DEFAULT 0 NOT NULL,
	`player_id` text,
	`sheet_mark` text,
	`version` text NOT NULL,
	`notes_version` text NOT NULL,
	`changed_by` text,
	`changed_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`changed_by`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `wiki_pages_slug` ON `wiki_pages` (`campaign_id`,`slug`);--> statement-breakpoint
ALTER TABLE `session_logs` ADD `by_player` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The pages campaigns had before become lore. One brought over from EmDash comes first: it was the
-- one shown where both had an address. Its blocks become paragraphs of plain words: that is all the
-- ones there were had. One only whoever runs the circle could read stays behind where somebody else
-- GMs the campaign, since a hidden page is that GM's to read.
INSERT OR IGNORE INTO wiki_pages (id, campaign_id, slug, title, kind, body, hidden, version, notes_version, changed_at, created_at)
SELECT lower(hex(randomblob(16))), c.id, w.slug, json_extract(w.data, '$.title'), 'lore',
  coalesce((SELECT group_concat(words, char(10) || char(10)) FROM (
    SELECT (SELECT group_concat(json_extract(s.value, '$.text'), '') FROM json_each(b.value, '$.children') s) AS words
    FROM json_each(w.data, '$.content') b WHERE json_extract(b.value, '$._type') = 'block' ORDER BY b.key)), ''),
  coalesce(json_extract(w.data, '$.visibility'), 'members') = 'organisers',
  lower(hex(randomblob(16))), lower(hex(randomblob(16))), w.updated_at, w.updated_at
FROM words w JOIN campaigns c ON c.id = json_extract(w.data, '$.game')
WHERE w.collection = 'pages' AND json_extract(w.data, '$.title') IS NOT NULL
  AND (coalesce(json_extract(w.data, '$.visibility'), 'members') != 'organisers' OR NOT EXISTS (
    SELECT 1 FROM campaign_members m WHERE m.campaign_id = c.id AND m.role = 'gm' AND m.user_id IS NOT
      (SELECT o.owner_user_id FROM circles o WHERE o.id = coalesce(c.circle_id, 'kith'))));
--> statement-breakpoint
INSERT OR IGNORE INTO wiki_pages (id, campaign_id, slug, title, kind, body, hidden, version, notes_version, changed_by, changed_at, created_at)
SELECT lower(hex(randomblob(16))), p.target_id, p.slug, p.title, 'lore', p.body, p.visibility = 'organisers',
  lower(hex(randomblob(16))), lower(hex(randomblob(16))), p.updated_by, p.updated_at, p.created_at
FROM pages p JOIN campaigns c ON c.id = p.target_id WHERE p.target_type = 'campaign'
  AND (p.visibility != 'organisers' OR NOT EXISTS (
    SELECT 1 FROM campaign_members m WHERE m.campaign_id = c.id AND m.role = 'gm' AND m.user_id IS NOT
      (SELECT o.owner_user_id FROM circles o WHERE o.id = coalesce(c.circle_id, 'kith'))));
--> statement-breakpoint
INSERT INTO wiki_edits (page_id, person_id, gm_only, title, kind, summary, body, gm_notes, at)
SELECT id, changed_by, hidden, title, kind, summary, body, '', changed_at FROM wiki_pages;
