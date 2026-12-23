/** The bot Worker's bindings (`cloudflare.config.ts`), as its handlers read them. */
export interface Env {
  readonly DISCORD_APPLICATION_ID: string
  readonly DISCORD_PUBLIC_KEY: string
}
