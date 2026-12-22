# @kithtown/core

Game-neutral contracts every Kith Framework package and SRD site shares. No game text lives here.

- `Source`, `formatCitation`, `isSource`: where a rule came from (`SRD 2.0 p.12`).
- `slugify`, `isSlug`, `entityPath`: slugs are the only ids links use (`/classes/bard/`).
- Derived share links: a thing marked Public has one link worked out from its id and name, nothing stored (`sharePath('pilot', id, 'Rook Vance')` is `/p/pilot/rook-vance-0a1b2c3d4e5f`; `parseShareSegment` and `segmentNames` read it back, a full id too). `visibilityOf` turns the Public flag and the group's reach into `private`, `game` or `link`. Token links in a D1 table are `@kithtown/worker/backup`'s `createShares`.
- Game packs, what players write and may list for everyone: `PackMeta` (id, name, author, `LicenceTick`) is the envelope a site's own pack extends. `packListingRefusals` says why one cannot be listed yet (not shared by link, no name, author or licence, licence not ticked), `isPackListed` adds the maker's opt-in and an admin's takedown, `licenceTickText` words the tick, and `reportReason` holds a report to `REPORT_REASON_MAX`. The shelf they live on is `@kithtown/worker/kith/packs`.
- `loadAbout`: Jrvs's "About the dev" bio for a site's About page, read at build from [jrvs-works/about](https://github.com/jrvs-works/about) (`ABOUT_URL`) and parsed into a `heading` and `paragraphs` of text and link runs that the site renders in its own look. It never throws: offline it uses the kit's copy, `ABOUT_FALLBACK`. `parseAbout` holds a file to the shape (one `# Heading`, plain paragraphs, links only).
- `GameConfig`, `defineGame`, `currentEdition`: a game's books, editions and licence manifest, checked at load.
- `createRegistry`: the family's game registry, e.g. for a game typeahead.
- Dataset checks, each reporting a `Diagnostic` (`check`, `file`, `path`, `message`): `findDuplicateIds`, `findSlugCollisions`, `findBrokenLinks`, `findSelfCitations`, `findDuplicateKeys` (a JSON key written twice, which `JSON.parse` hides) and `validateCollections` (any [Standard Schema](https://standardschema.dev): zod, valibot, arktype). `selectChecks` reads `--only=a,b`; `formatDiagnostics` prints the report.
- Editions: freeze a past edition (`snapshotOf`, `fromSnapshot`), list them (`orderEditions`, `editionPairs`), and show what changed (`diffEditions`, `diffCollection`, `diffEntity`, `wordDiff`).
- The errata ledger: which official corrections touch which entity, in the site's own words (`parseErrataLedger`, `errataFor`, `brokenErrata`).
- Search ranking, so every matcher on a site ranks a hit the same way: `tokenizeSearchQuery` (a question cut back to its key words), `matchSearchTokens` (every word lands, with one-slip typo forgiveness on the name only), `scoreSearchMatch` (name-priority tiers, word forms, aliases), `suggestSearchQuery` ("did you mean"). A game passes its own data as `SearchRanking`: aliases (`searchAliasTable({ 'Hit Points': ['HP'] })`) and a boost for the kinds that are its rules.

```ts
import { defineGame, formatCitation } from '@kithtown/core'
```

MIT. Part of [the Kith Framework](https://dev.kith.town).
