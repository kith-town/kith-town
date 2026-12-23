CREATE TABLE `campaign_conduct` (
	`campaign_id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `person_conduct` (
	`user_id` text PRIMARY KEY NOT NULL,
	`body` text NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`discord_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- What was the site-wide code of conduct is Jrvs's own (Jrvs, Dec 23), word for word: the GM of Kith's first circle.
INSERT INTO `person_conduct` (`user_id`, `body`)
SELECT c.`owner_user_id`, '## Respect the game

It is a privilege to come together and play games like this. Take everyone as they are, and interact with the story we are telling collectively. Lean in. Dork out. Bring your shit. Let’s get weird.

## Respect each other’s time

We get precious few opportunities to spend time with each other. Needing to step away for a day, from a game, running late, had a tough one, etc. All human. Just let us know ASAP rather than letting guilt linger.

## Give each other grace

It’s all our first time being alive. We will make mistakes, we will annoy each other, and we may even hurt each other’s feelings. This is the bargain we make when we want to play games that make us feel things. Keep it on the court, and remember that we are all friends.

## Don’t be an asshole

Bigotry, harassment, continued patterns of breaking boundaries and agreed upon rules, and overall being an unpleasant games partner will get you un-invited and kicked out.

## Say if it sucks

This is fun make believe time. If we ever cross the line into real hurtful experiences, traumas, we *stop and take some time*. We have a universal stop sign button on every game’s page in the app, and a suggestion box for private communication. I am always available to chat about anything.

## I’m God, fuck you

At the end of the day, this is my server, and I’ll kick you out if you suck. I doubt I’ll have to, but, live in fear.'
FROM `circles` c JOIN `users` u ON u.`discord_id` = c.`owner_user_id` WHERE c.`id` = 'kith';
