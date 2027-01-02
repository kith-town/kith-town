# @kithtown/saving

One way to save, for every site on the Kith Framework. Installed as `kithtown/saving`.

A change is an **edit** (`Op`): which fields it sets or takes away, and the copy it was made on. A page keeps each edit on the device until the keeper answers. The keeper applies it, or refuses one made on an older copy and sends the newer one back. The page then merges the two and sends the edit again. An edit keeps its id when it is sent again, so it counts once.

Where two devices changed the same value, each to something else, the player is asked which to keep. Until they answer, the account's value stands.

| Import | What it has |
| --- | --- |
| `kithtown/saving` | The rules, with no browser or database: `createApplyOp`, `applyBatch`, `foldOps`, `diffBodies`, `merge3`, `mergeText`; `entityLog` and `takenBack` for a change log and its undo |
| `kithtown/saving/browser` | `createSavedList`, a list kept in localStorage and the account; `createGmCopy`, a player's item on their GM's page; `createQueue`, the waiting edits alone, for a site with a link of its own |
| `kithtown/saving/d1` | `handleSavedList`, the list's routes; `handleGmEdit`, a GM's edits of a player's item; `SAVED_OPS_SQL` and `savedListSql` for the site's migration |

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

## A GM's edits

A campaign's GM edits its players' sheets directly. Each edit is saved to the player's account with the `source` `GM_EDIT` and the GM as its `author`, so the sheet's log can say so. The site gives it an address and checks there that the signed-in account runs the campaign the item plays in:

```ts
import { handleGmEdit } from 'kithtown/saving/d1'

const answer = await handleGmEdit(request, env.DB, characters, {
  gm: me.accountId,
  player,
  id,
  hidden: [['play', 'notes']],
  locked: ['portrait', 'campaign']
})
```

- `hidden` names what the player keeps to themselves, as a name in a field that holds an object: no answer holds it, and no edit changes it.
- `locked` is what a GM sees and can't change.
- On the GM's page `createGmCopy` holds the item in memory: `update` changes it, and `state()` is what to show, with the item's GM edits.
- The player's page reads its own item's with `readGmEdits`.
- `unseenGmEdits(key, id, edits)` is those the player hasn't seen in this browser, and `sawGmEdits(key, id, edits)` marks them seen: `<st-gm-edits>` of `kithtown/ui` says them over the sheet.
- A site with a link of its own gives the edit that `source` itself.

## A site with a link of its own

A site that saves over a socket gives `createQueue` its own `store` (where the waiting edits are kept) and `send`, and the queue does the rest: folding, merging, sending again.

- `send` answers `declined` for an edit that can never go in, whatever is added to it. That edit alone is set aside with why, and the ones after it carry on. `queue.aside()` lists those, and `madeAgain` is what one of them would change on the copy as it is now.
- `asksAside` keeps each question in the same place, as the player's value in an edit set aside. Their next edit of that value answers it.
- `align` is for a game that names things by their place: with two lasers, the second is `laser#2` until the first comes off. It gives the three copies names that stay put, for the merge and for the questions' paths, and the way back.
- `together` is for an edit whose values belong together, as a payment and what it paid for: where one of them was changed elsewhere, the whole edit is set aside rather than half of it saved.
- `renamed` says when an edit goes on under another id, for a page that knows its edits by id.

On the server, `applyBatch` takes a group of edits whole or not at all, and `entityLog` turns the stored ones into rows, one for each field. `takenBack` is a change undone on the copy as it is now: what was changed since stays.

MIT. Part of [the Kith Framework](https://dev.kith.town).
