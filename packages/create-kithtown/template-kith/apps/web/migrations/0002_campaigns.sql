-- Signing in through Kith.town ties each account to one there (HAND_OFF_TIE_SQL of
-- kithtown/worker/d1).
-- Each account's tie to the sibling site's account it was handed on from.
alter table accounts add column central_id text;
create unique index if not exists accounts_by_central_id on accounts(central_id);

-- The campaigns here that are kept on Kith.town (kithtown/kith/worker).
--
-- `id` is this site's own key for the campaign. `kith_campaign_id`: the one it is linked to, or
-- null. `asked_id`: the one Kith.town made for it, linked once its GM signs in there.
-- `let_alone`: Kith.town let it go, so it is not asked for from here again. `taken_off`: its GM
-- took it off Kith.town for good (the campaign it had there, or ''), and Kith.town is refused too.
--
-- The rest is Kith.town's copy, whole and numbered: a higher `number` replaces a lower one.
-- `link` is null without one, and `let_go` the last link it had, so a late copy links nothing.
-- `before` is the copy it replaced, to put one back by hand; `settled`, the last number written
-- into the campaign; `invite`, Kith.town's last code; `waiting`, its players with no account here.
-- `channel_id` is the Discord channel Kith.town last gave it, once bound, and `channel_tried` one
-- that could not be, asked about again an hour after `channel_tried_at`.
create table if not exists kith_campaigns (
  id text primary key,
  kith_campaign_id text,
  linked_at integer,
  asked_id text,
  let_alone integer not null default 0,
  taken_off text,
  link text,
  number integer not null default 0,
  copy text,
  before text,
  settled integer not null default 0,
  invite text,
  waiting text not null default '[]',
  let_go text,
  taken_at integer,
  channel_id text,
  channel_tried text,
  channel_tried_at integer
);
create index if not exists kith_campaigns_by_kith on kith_campaigns(kith_campaign_id);
create index if not exists kith_campaigns_by_invite on kith_campaigns(invite);

-- Kith.town's campaigns that are hidden, there and here, until whoever ran them signs in there again.
create table if not exists kith_away (
  kith_campaign_id text primary key,
  away_at integer not null
);

-- Who said yes to keeping their campaigns on Kith.town, asked once before their first.
create table if not exists kith_members (
  account_id text primary key references accounts(account_id) on delete cascade,
  linked_at integer not null
);

-- A campaign about to be made here for one on Kith.town: its GM picked it, or Kith.town asked.
-- The id is chosen first, so a try cut short is finished under the same one, and two at once make
-- one campaign. `made_at` once it is here.
create table if not exists kith_starts (
  account_id text not null references accounts(account_id) on delete cascade,
  kith_campaign_id text not null,
  site_campaign_id text not null,
  name text not null,
  picked_at integer not null,
  made_at integer,
  primary key (account_id, kith_campaign_id)
);
create index if not exists kith_starts_by_campaign on kith_starts(site_campaign_id);

-- Who left a campaign here, or was taken off it, by Kith.town's name for them, which outlives
-- their account here: no copy of one that has ended seats them again.
create table if not exists kith_players_off (
  id text not null,
  person text not null,
  off_at integer not null,
  primary key (id, person)
);

-- Each campaign's stop sign (kithtown/kith/worker): `state` is JSON, and `version` counts its changes.
create table if not exists kith_stops (
  id text primary key,
  state text not null,
  version integer not null
);

-- The site's own campaigns (src/worker/kith.ts), by the id in their address. A deleted one keeps
-- its row, emptied, so it is never made again under that id.
create table if not exists campaigns (
  id text primary key,
  name text not null,
  gm text,
  created_at integer not null,
  deleted_at integer
);
create index if not exists campaigns_by_gm on campaigns(gm);

-- Who plays in one. Its GM is not a player.
create table if not exists seats (
  campaign_id text not null references campaigns(id) on delete cascade,
  account_id text not null references accounts(account_id) on delete cascade,
  joined_at integer not null,
  primary key (campaign_id, account_id)
);
create index if not exists seats_by_account on seats(account_id);
