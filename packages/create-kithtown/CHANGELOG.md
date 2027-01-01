# create-kithtown

## 10.3.0

No changes in this release.

## 8.2.0

### Minor Changes

- [#600](https://github.com/kith-town/kith-town/pull/600) [`70c66b1`](https://github.com/kith-town/kith-town/commit/70c66b10b5778fcb65d2f320da24d82fe37a3972) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A game site joins Kith.town one way. `kithCampaigns(site)` in `kithtown/kith/worker` keeps a site's campaigns there: it starts, links, changes, hands over, hides and lets go of one, takes Kith.town's copies, binds its Discord channel, answers the `KithSite` calls and checks them nightly, over the tables of `KITH_CAMPAIGNS_SQL`. A site brings a `CampaignSite`, what is its own. `<st-hand-over>` (`kithtown/kith/ui/hand-over`) lets a GM hand a campaign to one of its players. `bun create kithtown <domain> --kith` writes a site that is connected already. The `observability` gate reads past an Astro `<script />` that closes itself.

## 6.0.0

### Patch Changes

- [#570](https://github.com/kith-town/kith-town/pull/570) [`9d6fcbf`](https://github.com/kith-town/kith-town/commit/9d6fcbf17571ebf326435ff736e6bac0f31d4a7a) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The kit is one package, and what no site used is gone.
  
  | Gone | Instead |
  | --- | --- |
  | `@kithtown/api`, `astro`, `bot`, `client`, `core`, `gates`, `rules`, `ui`, `worker` on npm | `kithtown/api` and so on; `@kithtown/core` is `kithtown`, `@kithtown/ui/kith/…` is `kithtown/kith/ui/…` |
  | `kithtown/ui/arrive`, `kithtown/ui/data-table` (and its CSS), `kithtown/ui/svelte`, `kithtown/kith/ui/managed-by`, `<st-band>` | Nothing: no site used them |
  | React wrappers for elements no site draws in React, and Astro wrappers likewise | The element's own tag, after `import 'kithtown/ui/<element>'` |
  | `sessionDay`, `sessionHour`, `sessionWhen`, `readListFilter`, `writeListFilter`, `hasPicked`, `holdsWords` | The site's own |
  | `KithClient`'s `agenda`, `answerPoll`, `campaigns`, `campaignSessions`, `character`, `circle`, `directory`, `leave`, `roster`, `seat` | `campaignTable`, `changeCampaign`, and the copy `KithSite.campaign` is sent |
  | `fakeKith`'s `state.seats`, `state.left`, `state.characters` | `state.seated`, which a test may change |
  | Options: auth's `callbackOrigin`, `previewSuffix` and `handOff.relayPages`; `speculationRules`' `eagerness`; `csp.maxInlineScripts`; the pack shelf's `reasonMax`; `dropPhotos`' `isKey`; the gates' `ungated`, `skipDirs`, `sharedKeys`, `testFile` and `initCall` | The default each had |
  | `syncKithSeat`, `KithSeatCharacter` | Nothing: Kith.town asks the site who plays whom |
  
  `KithSite.characters` is required. `provision`, `adopt`, `seat`, `unseat`, `seated`, `shown`, `renamed` and `linked` are optional: Kith.town no longer calls them, so a site drops its handlers, and the next major drops them from the type.
  
  New: `kithtown/ui/caret`, where a place in a text area's words is drawn.

## 5.4.0

### Minor Changes

- [#558](https://github.com/kith-town/kith-town/pull/558) [`98ec79e`](https://github.com/kith-town/kith-town/commit/98ec79e58b8037ca6068bd9571a8c659f9f2276c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A page stays styled through a deploy. `kithtown gates carry-assets` (`site.carry` in `deployPreset`) keeps the last release's hashed files in the next one for a day, and `firstLoadHeadScript()` reloads a page whose own stylesheet or script a deploy is still bringing.

## 4.0.0

### Patch Changes

- [#503](https://github.com/kith-town/kith-town/pull/503) [`fbf41ed`](https://github.com/kith-town/kith-town/commit/fbf41edf6d51b534decb87a9c4ae80ced1eb0087) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's `AGENTS.md` asks for the tests a change touches, one code review and one pull request with auto-merge on, and leaves the full check to CI.

- [#514](https://github.com/kith-town/kith-town/pull/514) [`afb410a`](https://github.com/kith-town/kith-town/commit/afb410a40ddec637c8d8d23fa2791afb35535dc2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's `bun run typecheck` uses Bun's own type checker, `bun check`, in place of `tsc`. It needs Bun 1.5.

- [#511](https://github.com/kith-town/kith-town/pull/511) [`cf735a1`](https://github.com/kith-town/kith-town/commit/cf735a144e006b90faaf1f2e64984133f6bbab91) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Dependencies are up to date. `@kithtown/astro` uses `@astrojs/sitemap` 3.7.8, and a new site from `create-kithtown` starts on Biome 2.6.11, Lefthook 2.3.3 and wrangler 4.175.0.

- [#513](https://github.com/kith-town/kith-town/pull/513) [`664990e`](https://github.com/kith-town/kith-town/commit/664990e866fe5e36ae1b91b30a1873c666c0f167) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the design audits of the three sites found that belongs in the kit.
  
  **To change in a site**
  
  - `--st-danger` and `--st-on-danger` are now only the fill and words of a button that can't be taken back, one red (`#9c1f1f`) on every site. Red words and outlines read the new `--st-danger-ink`, which is lighter on dark by itself. A site that set `--st-danger` for words sets `--st-danger-ink`; one that set it for buttons drops it. On a dark side, `--st-side-danger-edge` and `--st-side-danger-ink`.
  - Elements draw a focus ring in two parts, light then dark, and no longer read `--st-focus`. `kithtown/ui/focus.css` gives the site's own controls the same ring, and leaves room under a stuck bar.
  - On a phone `<st-sheet halves>` and `<st-campaign halves>` stand in one order: name and actions, tabs, side, page. `--st-pages-stick: sticky` keeps the tabs at the top.
  - `<st-sign-in>` asks for a password once, with a Show button and its rule under it. A test that filled in "Password again" stops doing so.
  - The theme toggle's first press always changes what is on screen.
  - The Kith.town section on a game site takes that site's fonts and surfaces; only the mark keeps its colour. Signed out, `<st-link-dialog>` says "Sign in to start a campaign" and nothing about deleting an account.
  - The words are "Stop Sign" and "X-Card" everywhere, the Discord bot's included.
  
  **New**
  
  - `kithtown/ui/focus` (`keepPlace`, `markPlace`, `backTo`, `focusWords`, `focusPage`) and `kithtown/ui/say` (`say`): where the keyboard goes when what it pressed is gone, and one polite status line a page.
  - `<st-offline>`, `<st-dialog guard>`, `<st-stop-notice band>`, `<st-sign-in reason>`, `<st-state kind="error">`, and `first` on `confirmDialog()`.
  - A dialog opened from a menu gives focus back to the menu's button. A question about something that can't be undone starts on its safe button.
  - Tabs that don't fit fade at the end that has more, and the picked one stays in view.
  - `<st-search>` says how many results it found, and its empty message is no longer a list.
  - Checkboxes, radios and selects are drawn alike on every device. High contrast mode shows what is picked, pressed and current. On touch screens small buttons take a 44px press and fields use 16px text.
  - Tokens for the corners, head and lettering of dialogs, questions and safety cards.
  - `readChangelogWeeks` (`kithtown/astro/changelog`): what's new by the week, new things apart from fixes.
  - `zoneLabel` and `zoneName` in the core: "New York, America (GMT-5)".
  - The `textFloor` gate: no text under 12px.

- [#508](https://github.com/kith-town/kith-town/pull/508) [`759fdbb`](https://github.com/kith-town/kith-town/commit/759fdbb82d661e4d54e306fb2bead18d7ca6e950) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's second section is called Builder, as on SalvageUnion.io and Duality.town. Its address is still `/build/`.

- [#512](https://github.com/kith-town/kith-town/pull/512) [`b590f23`](https://github.com/kith-town/kith-town/commit/b590f23cdbfdc5f83b9afd47b45d0ec29733fb4e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site starts on Bun 1.5.0 and TypeScript 7.1.2.

## 3.15.0

### Minor Changes

- [#492](https://github.com/kith-town/kith-town/pull/492) [`cd183d8`](https://github.com/kith-town/kith-town/commit/cd183d8e7941579e1fe077dbbd73b2542dcd898e) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `<st-campaign-card variant="member">` is a page of its own for a campaign's Kith.town tab. It follows the site's light or dark mode, through the `color-scheme` the page sets, still in Kith.town's own colours. It is always open: the fold is gone, with `closed`, `expand-label`, `collapse-label` and `st-toggle`. Where there is room, the sessions coming up and the Discord channel stand beside the next session, the recap is shown whole, and the button to Kith.town is in the header.

## 3.12.0

### Minor Changes

- [#465](https://github.com/kith-town/kith-town/pull/465) [`cb8facc`](https://github.com/kith-town/kith-town/commit/cb8facc6ec1d73c8ddc99bebc937e22871b559eb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site builds and deploys with `cf`, Cloudflare's command line tool. `cloudflare.config.ts` replaces `wrangler.jsonc` in the site and its bot, on Astro 7.5 and its Cloudflare adapter 15, and the database's id is written once, in `apps/web/database.ts`. wrangler stays only to bundle the bot, which `cf` hands to it. There is no `bun run types` any more: the bindings the code reads are typed by hand beside it.

## 3.10.0

### Patch Changes

- [#448](https://github.com/kith-town/kith-town/pull/448) [`74ffd54`](https://github.com/kith-town/kith-town/commit/74ffd54573a36cd2ae32c5046e4ecfa2b5a5c2ef) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site holds `css-select` at 7, whose `domutils` 4 fixes GHSA-42h4-gpjh-8xhf.

## 3.6.0

### Patch Changes

- [#412](https://github.com/kith-town/kith-town/pull/412) [`c89162d`](https://github.com/kith-town/kith-town/commit/c89162d522c820b7d7be8edec02d0f38520d5b98) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's setup steps use `cf`, Cloudflare's new command line tool, for its database and secrets, and its agent settings ask before `cf` changes production.

## 3.5.0

### Patch Changes

- [#409](https://github.com/kith-town/kith-town/pull/409) [`6c6e9fa`](https://github.com/kith-town/kith-town/commit/6c6e9faae1ac1667e6880380fe74c5e17e07c6b5) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The shared CI and about repos moved from `jrvs-works` to `alxjrvs`: new sites call `alxjrvs/ci`, and the "About the dev" text is read from its new address.

## 3.1.0

### Minor Changes

- [#383](https://github.com/kith-town/kith-town/pull/383) [`8077db2`](https://github.com/kith-town/kith-town/commit/8077db2c7dcf161d9cc4aeb0adfcd3497c7336a4) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site starts laid out like Duality.town and SalvageUnion.io: a workspace with the site and its Worker (`apps/web`, with Discord sign-in and accounts in D1), a Discord bot on its own Worker (`apps/discord-bot`, on `kithtown/bot`, with `/rule` and `/roll`), the game's data as a package both read (`packages/reference`), and deploys through `deployPreset`. It gains the `workers`, `migrations`, `observability` and reference gates, and `/api/info.json` from its game config.
  
  It also gets the `bunfig.toml` the packed tarball had been leaving out, with its three-day install hold.

## 3.0.0

### Patch Changes

- [#378](https://github.com/kith-town/kith-town/pull/378) [`d212d31`](https://github.com/kith-town/kith-town/commit/d212d31742ebbe9b258aa72dd1d4e9bcbd217885) Thanks [@alxjrvs](https://github.com/alxjrvs)! - Kith.town's own pieces are one opt-in area, `kithtown/kith/…`, so a site built on the kit never takes them in by default. What moved:
  
  | Was | Is |
  | --- | --- |
  | `kithtown/ui/campaign`, `campaign-card`, `managed-by`, `sign-in` (and under `react/`, `vue/`, `astro/`) | `kithtown/kith/ui/…` |
  | `kithtown/ui/sign-in.css` | `kithtown/kith/ui/sign-in.css` |
  | `kithtown/worker/kith` | `kithtown/kith/worker` |
  | `kithtown/worker/rooms`, `kithtown/worker/packs` | `kithtown/kith/worker/rooms`, `kithtown/kith/worker/packs` |
  | `kithAccountSettings`, `KITH_ACCOUNT_URL`, `KITH_PRIVACY_URL` from `kithtown` or `kithtown/core/privacy` | `kithtown/kith/core` |
  | `privacyBasics({ signIn: 'kith' })` | `privacyBasics({ signIn: KITH_ACCOUNT })`, `KITH_ACCOUNT` from `kithtown/kith/core` |
  | `kithtown/astro/Head.astro` | `kithtown/astro/head` |
  | `headTags`, `renderHead`, `componentEmbedScript` and the rest from `kithtown/astro/head` | `kithtown/astro/head-tags` |
  
  In a single package the area is its `kith` subpaths: `@kithtown/ui/kith/campaign`, `@kithtown/worker/kith/rooms`, `@kithtown/core/kith`. `@kithtown/ui/ssr` and `@kithtown/ui/svelte` no longer know Kith.town's elements; `@kithtown/ui/kith/ssr` and `@kithtown/ui/kith/svelte` do.
  
  Dropped, because no site used them: `rules/web`, and from `ui` `clock`, `feed`, `track`, `seat`, `grid`, `campaign-head`, `pack-editor`, `licence-tick`, `report-queue`, `managed-panel`, `visibility` and `offline-banner`.
  
  `accountSettings(site, account)` gives the settings words for a site that signs in through any central account.

## 2.30.0

### Patch Changes

- [#374](https://github.com/kith-town/kith-town/pull/374) [`0073d6a`](https://github.com/kith-town/kith-town/commit/0073d6a2855e4c8516910da3ce1fbdaabafdaa03) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site overrides `parse5` to 8.1.1, past the denial of service in 7.x (GHSA-wp8c-jm64-5g84) that `@lit-labs/ssr` still asks for.

## 2.29.0

### Minor Changes

- [#370](https://github.com/kith-town/kith-town/pull/370) [`136079c`](https://github.com/kith-town/kith-town/commit/136079c941ad864f55dbaaebeea64642c551e460) Thanks [@alxjrvs](https://github.com/alxjrvs)! - What the sites needed to come back onto the kit. `@kithtown/bot/rest`: `discordRest(token, { retries })`, a bot's own calls to Discord's REST API over `fetch` alone (each attempt timed out, a POST never sent twice after a server error), and `DiscordRestError` for a refusal. `deployCommands` now times out and tries again after a server error or a dropped connection. `@kithtown/ui`: `<st-page native>`, the page shell around a site's own header, `<main>` and footer, with its layout in `@kithtown/ui/page.css` so it needs no script; `st-page` prints as a plain block. `@kithtown/gates/biome`: the one code format every Kith Framework repo extends. New sites extend it, on Bun 1.4.5.

## 2.28.0

### Minor Changes

- [#368](https://github.com/kith-town/kith-town/pull/368) [`35c163f`](https://github.com/kith-town/kith-town/commit/35c163f70e7e27ebde95e13eccf86bb23705852c) Thanks [@alxjrvs](https://github.com/alxjrvs)! - SalvageUnion.io's tooling, now the kit's. `@kithtown/astro`: `csp: { hashInlineScripts: true }` names every inline script the pages run by hash in `_headers`' `script-src`, so a site's CSP needs no `'unsafe-inline'`; `<Head>` takes `jsonLd`, `breadcrumbs` and `speculation`, and `@kithtown/astro/head` gives `headScripts`, `jsonLdScript`, `breadcrumbList` and `speculationRules` for other renderers. `@kithtown/gates`: the `workers` gate (every Worker of one shape, Logs, Issues and source maps on), the `bundleSize` gate, `deployPreset` (a site's whole Workers Builds command table from its settings), and `bundleBudget` and `timingBudget` in `@kithtown/gates/playwright`. `@kithtown/rules`: `find --only=<words>` and `--all`, `--raw` falling back to a text's flow layer, a hyphen split across a column break rejoined, and no hits before a text's first page. `@kithtown/core`: `findSlugCollisions` names rows with `labelOf`. New sites get the strict CSP, speculation rules and a bundle budget.

## 2.27.0

### Patch Changes

- [#344](https://github.com/kith-town/kith-town/pull/344) [`4b9197b`](https://github.com/kith-town/kith-town/commit/4b9197b3820c18b4c7b48db480c0822f74714e37) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the Kith.town section (`<st-campaign-card variant="member">`, or `<st-managed-by>` before a campaign is on Kith.town) leads a campaign's home, its Overview tab, on every game site; `st-campaign`, the card and a new site's AGENTS.md say so.

- [#345](https://github.com/kith-town/kith-town/pull/345) [`2cb7c1e`](https://github.com/kith-town/kith-town/commit/2cb7c1e5d3fd4ae71677f6f23d9f3e48f2c71bbd) Thanks [@alxjrvs](https://github.com/alxjrvs)! - A new site's gates now include `no-rules-text`, so private rules text can't be committed from day one. The term finder's examples use an invented game.

- [#347](https://github.com/kith-town/kith-town/pull/347) [`323d778`](https://github.com/kith-town/kith-town/commit/323d778b298a92b3c1a700a6fad4e8bd2282c0bb) Thanks [@alxjrvs](https://github.com/alxjrvs)! - docs: the framework is the Kith Framework; Kith.town is the site, the campaign hub at kith.town. Package descriptions, READMEs and a new site's README and AGENTS.md say so. Changelogs drop the empty entries every fixed-group release left behind.

## 2.25.0

### Patch Changes

- [#325](https://github.com/kith-town/kith-town/pull/325) [`383bd23`](https://github.com/kith-town/kith-town/commit/383bd236853f0f72fce84c0a0cd5387ac6548763) Thanks [@alxjrvs](https://github.com/alxjrvs)! - The privacy pieces have their own entry, `@kithtown/core/privacy` (`kithtown/core/privacy`), so a site's browser code that imports `kithAccountSettings` keeps it in that page's chunk instead of the chunk every page shares. `kithtown` now carries core's subpaths under `kithtown/core/<name>`. The root still exports them too.

## 2.24.0

### Minor Changes

- [#324](https://github.com/kith-town/kith-town/pull/324) [`8d79ec1`](https://github.com/kith-town/kith-town/commit/8d79ec1ee212a57a5fd623ec68fa5f14f10efeca) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `privacyBasics({ site, contact, signIn })` gives the privacy sections every family site says the same way (who runs it, email, what it never does, your rights, children, changes), and `kithAccountSettings(site)` the words a site's settings show for what lives on Kith.town (`KITH_ACCOUNT_URL`). A new site from `bun create kithtown` gets a `/privacy/` page built on them.

## 2.13.0

### Minor Changes

- [#245](https://github.com/kith-town/kith-town/pull/245) [`f23a247`](https://github.com/kith-town/kith-town/commit/f23a2476167dc433c30137a182464850447e43f2) Thanks [@alxjrvs](https://github.com/alxjrvs)! - New sites enable the `kithtown` Claude Code plugin (its baseline settings) and get an `AGENTS.md` with the family's rules and a `CLAUDE.md` that imports it.

- [#238](https://github.com/kith-town/kith-town/pull/238) [`a935078`](https://github.com/kith-town/kith-town/commit/a9350782b4caab25d00e01c539f19301dfea3613) Thanks [@alxjrvs](https://github.com/alxjrvs)! - New sites get one gate registry (`bun run check`, pre-push, CI), Biome, the bunfig install hold, CI on jrvs-works/ci@v1, Deploy, workflow lint and Dependabot for the JRVS.works libraries.

- [#248](https://github.com/kith-town/kith-town/pull/248) [`219e55a`](https://github.com/kith-town/kith-town/commit/219e55a0c942fde01e08aae79bcb5a8c2373243d) Thanks [@alxjrvs](https://github.com/alxjrvs)! - `--rules-repo <repo>` wires a new site to its game's private rules repo: `bun run rules:find` and `rules:extract`, a gitignored `rules/`, and an `AGENTS.md` section on citing a rule.

- [#226](https://github.com/kith-town/kith-town/pull/226) [`571279b`](https://github.com/kith-town/kith-town/commit/571279bcc2c45bd98ba445813ce7f2d53e956e07) Thanks [@alxjrvs](https://github.com/alxjrvs)! - New: `create-kithtown`, so `bun create kithtown moves.town` starts a game site on `kithtown`: Reference, Build and Campaigns, the kit's page shell and footer stamps, baseline headers, llms.txt and a Workers Static Assets config.
