# kithtown

Game-neutral contracts every Kith Framework package and SRD site shares. No game text lives here.

- `Source`, `formatCitation`: where a rule came from (`SRD 2.0 p.12`).
- `isSlug`, `entityPath`: slugs are the only ids links use (`/classes/bard/`).
- Derived share links: a thing marked Public has one link worked out from its id and name, nothing stored (`sharePath('pilot', id, 'Rook Vance')` is `/p/pilot/rook-vance-0a1b2c3d4e5f`; `parseShareSegment` and `segmentNames` read it back, a full id too). `visibilityOf` turns the Public flag and the group's reach into `private`, `game` or `link`. Token links in a D1 table are `kithtown/worker/backup`'s `createShares`.
- Shared packs: `reportReason` holds a reader's report to `REPORT_REASON_MAX`. The shelf they live on is `kithtown/kith/worker/packs`.
- `loadAbout`: Jrvs's "About the dev" bio for a site's About page, read at build from [alxjrvs/about](https://github.com/alxjrvs/about) and parsed into a `heading` and `paragraphs` of text and link runs that the site renders in its own look. It never throws: offline it uses the kit's copy, `ABOUT_FALLBACK`.
- `LLM_STATEMENT`: Jrvs's LLM statement for a site's About page, a `heading` and plain `paragraphs`, the same on every site.
- `GameConfig`, `defineGame`: a game's books, editions and licence manifest, checked at load.
- Dataset checks, each reporting a `Diagnostic` (`check`, `file`, `path`, `message`): `findDuplicateIds`, `findSlugCollisions`, `findBrokenLinks`, `findSelfCitations` and `findDuplicateKeys` (a JSON key written twice, which `JSON.parse` hides). `selectChecks` reads `--only=a,b`; `formatDiagnostics` prints the report.
- The errata ledger: which official corrections touch which entity, in the site's own words (`errataFor`, `brokenErrata`).
- Search ranking, so every matcher on a site ranks a hit the same way: `tokenizeSearchQuery` (a question cut back to its key words), `matchSearchTokens` (every word lands, with one-slip typo forgiveness on the name only), `scoreSearchMatch` (name-priority tiers, word forms, aliases), `suggestSearchQuery` ("did you mean"). A game passes its own data as `SearchRanking`: aliases (`searchAliasTable({ 'Hit Points': ['HP'] })`) and a boost for the kinds that are its rules.

```ts
import { defineGame, formatCitation } from 'kithtown'
```

MIT. Part of [the Kith Framework](https://dev.kith.town).
