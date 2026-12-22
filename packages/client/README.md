# @kithtown/client

Kith's `/v1` API for other products: what [kith.town](https://kith.town) answers about a person's own games (their circles, campaigns, sessions and date polls) and the writes a player makes (answer a session, answer a poll).

- `openapi.json` (also `@kithtown/client/openapi.json`): the contract, generated from the Worker's own route schemas, so it can't drift from what Kith serves.
- Types for every answer: `Me`, `Circle`, `Campaign`, `Session`, `Poll`, `Listing` and the rest, plus `paths` and `components` for anything else, with `Answer<path, method>` and `Body<path, method>`.
- `kithClient(options)`: a typed client. Each method answers what the contract says or throws a `KithError` with the refusal's `status`, `code` and `message`. `baseUrl` defaults to `https://kith.town/api/v1`; a relative one (`/api/v1`) works only on a page, against its origin. Pass a service binding's `fetch` to call Kith from another Worker.

```ts
import { kithClient } from '@kithtown/client'

const kith = kithClient({ baseUrl: '/api/v1' })
const { campaigns } = await kith.campaigns()
await kith.rsvp(sessionId, { intent: 'in', note: 'running late' })
```

On kith.town's pages `/v1` is signed in with Kith's own cookie. A sister site's Worker reaches it through the KithGateway service binding instead, as the person the site signed in with Discord:

```jsonc
// the site's wrangler.jsonc
"services": [{ "binding": "KITH", "service": "kith", "entrypoint": "KithGateway", "props": { "site": "<its name>" } }]
```

```ts
import { kithGateway } from '@kithtown/client'

const kith = kithGateway(env.KITH, discordId) // leave the id out for what anybody may read
const agenda = await kith.agenda()
```

A game whose GM runs it on Kith is a **managed table**. The site keeps the Kith campaign's id beside its own game (`kithCampaignId` reads it from a pasted kith.town link, so the GM can paste the table's address) and shows it with `<st-managed-panel>` and `<st-managed-by>` from `@kithtown/ui`. `managedTable` reads what the panel needs and answers `null` when Kith has no such table or can't be reached, so the game plays on without Kith:

```ts
import { kithGateway, managedTable } from '@kithtown/client'

const table = await managedTable(kithGateway(env.KITH, discordId), game.kithCampaignId)
// table?.name, table?.url, table?.next (its next session, with your answer), table?.runs (may link or unlink)
```

A site's tests take `fakeKith()` from `@kithtown/client/testing` in place of the binding: one table with its GM, its players and a session to come, every answer in the contract's shape and every write Kith would refuse refused. `state` takes Kith down, hides the table or drops its channel, and keeps what the site asked:

```ts
import { fakeKith } from '@kithtown/client/testing'

const { binding, state } = fakeKith()
state.up = false // Kith can't be reached
```

Kith lets in only the sites it names, and through the gateway it shows what a player sees and takes their own answers (a session, a poll, a sign-up); running a table stays on kith.town. Anybody else's program uses a token, made on [their Profile](https://kith.town/profile), at `api.kith.town/v1`, with every read its person may make and the same answers:

```ts
const kith = kithClient({ baseUrl: 'https://api.kith.town/v1', headers: { authorization: `Bearer ${token}` } })
```

MIT. Part of [the Kith Framework](https://dev.kith.town).
