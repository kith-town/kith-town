CREATE TABLE `join_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`user_id` text NOT NULL,
	`state` text DEFAULT 'pending' NOT NULL,
	`asked_at` integer DEFAULT (unixepoch()) NOT NULL,
	`decided_at` integer,
	`decided_by` text,
	`place` text,
	`seen_at` integer,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `join_requests_one` ON `join_requests` (`campaign_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `join_requests_user` ON `join_requests` (`user_id`);--> statement-breakpoint
ALTER TABLE `campaigns` ADD `accepting_signups` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
-- Only a campaign still forming took sign-ups until now.
UPDATE `campaigns` SET `accepting_signups` = 0 WHERE `state` <> 'FORMING';--> statement-breakpoint
-- Whoever is on a waitlist now is told of a seat that comes up, as anybody put on one from here on is.
INSERT INTO `join_requests` (`id`, `campaign_id`, `user_id`, `state`, `decided_at`, `place`, `seen_at`)
  SELECT lower(hex(randomblob(16))), c.`id`, s.`user_id`, 'approved', unixepoch(), 'waitlisted', unixepoch()
    FROM `signups` s
    JOIN `campaigns` c ON c.`id` = s.`target_id`
    WHERE s.`target_type` = 'campaign_forming' AND s.`state` = 'waitlisted' AND c.`state` = 'FORMING'
      AND NOT EXISTS (SELECT 1 FROM `campaign_members` m WHERE m.`campaign_id` = c.`id` AND m.`user_id` = s.`user_id`);--> statement-breakpoint
-- Whoever still waited at a server's door has their seat, and what follows from one, once the new Worker is up.
INSERT INTO `jobs` (`id`, `kind`, `payload`, `idempotency_key`, `run_at`)
  SELECT k, 'campaign.place', json_object('userId', u, 'campaignId', c, 'change', 'counted'), k, unixepoch() + 900
    FROM (SELECT s.`user_id` AS u, c.`id` AS c, 'campaign.place:counted:' || s.`user_id` || ':' || c.`id` AS k
      FROM `signups` s
      JOIN `campaigns` c ON c.`id` = s.`target_id`
      JOIN `server_requests` r ON r.`user_id` = s.`user_id` AND r.`circle_id` = coalesce(c.`circle_id`, 'kith')
      WHERE s.`target_type` = 'campaign_forming' AND s.`state` = 'in' AND c.`state` <> 'CONCLUDED'
        AND (r.`state` = 'pending' OR (r.`state` = 'approved' AND r.`joined_at` IS NULL)))
  WHERE true
  ON CONFLICT (`id`) DO UPDATE SET `state` = 'pending', `run_at` = excluded.`run_at`, `attempts` = 0, `last_error` = NULL;
