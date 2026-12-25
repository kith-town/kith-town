import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core'

/** Sign-in's own tables. `schema.ts` hands these on with the rest. */

/**
 * The kit's sign-in (`@kithtown/worker/auth`, `SIGN_IN_SQL`), under Kith's own
 * names: `sessions` are game sessions here. An account is found by its Discord
 * id, which is what Kith keys everything else by; a session row holds only the
 * SHA-256 of the cookie's token, so a read of the database signs nobody in.
 * Kith keeps no Discord token: the code's access token is used once, to ask
 * who signed in. `src/privacy/delete.ts` deletes both, and counts them.
 * No test sign-in columns (`test_email`, `secret`): Kith never turns on the
 * kit's test sign-in, so those store calls must never name these tables.
 */
export const signInAccounts = sqliteTable('sign_in_accounts', {
  accountId: text('account_id').primaryKey(),
  discordId: text('discord_id').unique(),
  name: text('name'),
  avatarUrl: text('avatar_url'),
  email: text('email'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
  // Email-and-password sign-in (`passwordSignInSql`): the address it signs in
  // with, the PBKDF2 hash, and when the address was confirmed.
  passwordEmail: text('password_email').unique('sign_in_accounts_by_password_email'),
  passwordHash: text('password_hash'),
  emailVerifiedAt: integer('email_verified_at'),
  // Google sign-in (`googleSignInSql`): the Google account's `sub`.
  googleId: text('google_id').unique('sign_in_accounts_by_google_id'),
  // A Discord attached by hand to an account born by email or Google
  // (`linkedDiscordSql`); never ties a hand-off.
  linkedDiscordId: text('linked_discord_id').unique('sign_in_accounts_by_linked_discord_id')
})

/**
 * The kit's one-time tokens (`passwordSignInSql`): reset and confirm links,
 * proof of a recent sign-in, and taken-off records. Only each token's SHA-256.
 */
export const signInTokens = sqliteTable(
  'sign_in_tokens',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => signInAccounts.accountId, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    expiresAt: integer('expires_at').notNull()
  },
  t => [index('sign_in_tokens_by_account').on(t.accountId)]
)

/** The kit's sign-in rate limits (`passwordSignInSql`), per caller and per address. */
export const signInAttempts = sqliteTable(
  'sign_in_attempts',
  {
    key: text('key').primaryKey(),
    windowStart: integer('window_start').notNull(),
    count: integer('count').notNull()
  },
  t => [index('sign_in_attempts_by_window').on(t.windowStart)]
)

export const signInSessions = sqliteTable(
  'sign_in_sessions',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id')
      .notNull()
      .references(() => signInAccounts.accountId, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull()
  },
  t => [index('sign_in_sessions_by_account').on(t.accountId)]
)

/**
 * Sign in with Kith's passes (`@kithtown/worker/auth`, `HAND_OFF_SQL`): one a
 * game site asked for, kept a minute until that site's Worker redeems it. Only
 * the code's SHA-256 is kept. A pass names no table here but the account's id.
 */
export const signInPasses = sqliteTable(
  'sign_in_passes',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    audience: text('audience').notNull(),
    challenge: text('challenge').notNull(),
    expiresAt: integer('expires_at').notNull()
  },
  t => [index('sign_in_passes_by_expiry').on(t.expiresAt)]
)
