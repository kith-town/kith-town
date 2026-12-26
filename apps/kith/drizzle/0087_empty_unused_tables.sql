-- What the tables nothing uses still held (src/db/retired-tables.ts). Emptied ahead of the migration
-- that drops them, since deleting or downloading somebody's data no longer names them.
-- `pages` is left alone: 0080 kept back any it couldn't copy to a wiki. Production's is empty.
DELETE FROM `calendar_links`;--> statement-breakpoint
DELETE FROM `discord_tokens`;--> statement-breakpoint
DELETE FROM `funnel_events`;--> statement-breakpoint
DELETE FROM `page_views`;--> statement-breakpoint
DELETE FROM `seat_asks`;--> statement-breakpoint
DELETE FROM `site_seats`;--> statement-breakpoint
DELETE FROM `site_shown`;--> statement-breakpoint
DELETE FROM `site_renames`;--> statement-breakpoint
DELETE FROM `api_tokens`;--> statement-breakpoint
DELETE FROM `interest_claims`;--> statement-breakpoint
DELETE FROM `circle_organisers`;
