-- Accounts and sessions, as @kithtown/worker's sign-in keeps them.
--
-- An account's id is made on its first sign-in and found again by its
-- discord_id. name and avatar_url are Discord's, refreshed by every sign-in.
create table if not exists accounts (
  account_id text primary key,
  discord_id text unique,
  name text,
  avatar_url text,
  email text,
  created_at integer not null,
  updated_at integer not null
);

-- A session is a random token in an HttpOnly cookie; this keeps only its
-- SHA-256, so a read of the database signs nobody in.
create table if not exists sessions (
  id text primary key,
  account_id text not null references accounts(account_id) on delete cascade,
  expires_at integer not null
);
create index if not exists sessions_by_account on sessions(account_id);
