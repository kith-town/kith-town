-- Blank rows and copies in the tables nothing uses (src/db/retired-tables.ts), emptied ahead of the
-- migration that drops them, since deleting or downloading somebody's data no longer names them.
-- `funnel_events`, `page_views` and `calendar_links` keep their rows: they are saved nowhere else.
-- `pages` is left alone: 0080 kept back any it couldn't copy to a wiki. Production's is empty.
DELETE FROM `discord_tokens`;--> statement-breakpoint
DELETE FROM `seat_asks`;--> statement-breakpoint
DELETE FROM `site_seats`;--> statement-breakpoint
DELETE FROM `site_shown`;--> statement-breakpoint
DELETE FROM `site_renames`;--> statement-breakpoint
DELETE FROM `api_tokens`;--> statement-breakpoint
DELETE FROM `interest_claims`;--> statement-breakpoint
DELETE FROM `circle_organisers`;
