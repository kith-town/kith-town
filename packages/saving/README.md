# @kithtown/saving

One way to save, for every site on the Kith Framework. Installed as `kithtown/saving`.

A change is an **edit** (`Op`): which fields it sets or takes away, and the copy it was made on. A page keeps each edit on the device until the keeper answers. The keeper applies it, or refuses one made on an older copy and sends the newer one back. The page then merges the two and sends the edit again. An edit keeps its id when it is sent again, so it counts once.

Where two devices changed the same value, each to something else, the player is asked which to keep. Until they answer, the account's value stands.

| Import | What it has |
| --- | --- |
| `kithtown/saving` | The rules, with no browser or database: `createApplyOp`, `applyBatch`, `foldOps`, `diffBodies`, `merge3`, `mergeText` |
| `kithtown/saving/browser` | `createSavedList`, a list kept in localStorage and the account; `createQueue`, the waiting edits alone, for a site with a link of its own |
| `kithtown/saving/d1` | `handleSavedList`, the list's routes; `SAVED_OPS_SQL` and `savedListSql` for the site's migration |

## A list on a site

In a migration, after the `accounts` table: `savedListSql('characters')`, then `SAVED_OPS_SQL`. In the Worker, once the account is known and a write is known to come from the site's own page:

```ts
import { handleSavedList } from 'kithtown/saving/d1'

const answer = await handleSavedList(request, env.DB, me, {
  table: 'characters',
  one: 'character',
  maxBytes: 200_000,
  most: 100
})
```

On the page:

```ts
import { createSavedList } from 'kithtown/saving/browser'

export const saved = createSavedList<Character>({
  api: '/api/characters/',
  listName: 'characters',
  deletedKey: 'mygame.characters.deleted',
  holdingKey: 'mygame.characters.holding',
  session,
  nameOf: character => character.name,
  asks: clash => clash.path[0] === 'hitPoints',
  // The site's own store:
  all,
  update,
  replace,
  onLocalChange,
  upgrade: character => character
})
```

- `asks` says which values are worth a question; for the others the later edit wins. The page listens with `subscribe`, shows `asks()` and calls `answer()`.
- `mergeItem` is for a game whose fields depend on each other. Without it, two edits are merged value by value, and long text line by line.
- A save or delete the site refuses for good has the status `refused`, and `why()` is what the site said.
- `isAuto` names the sources of changes the site makes by itself, which are never asked about.
- `kept` goes to the kit's `signOutHere`.
- Every other writer of the table (a Discord bot, a rename) gives the row a later `updated_at` and writes only over the one it read. That number is the copy's version, and a page is always told it as the body's `updatedAt`.
- `saved_ops` holds what each edit changed and what was there before, up to about a million characters for each item, oldest dropped first. List it with the account's other tables for export and deletion.

MIT. Part of [the Kith Framework](https://dev.kith.town).
