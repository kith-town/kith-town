# The Kith.town brand

Kith.town's design system: the name, the mark, the wordmark, the colours, the pattern and the rules
that hold them together. Every file in `svg/` is drawn, not typed, so none of it needs a font.
Designed on the "Kith brand directions" canvas, Dec 2026.

## The name

- Two names, two things (Jrvs, 18 Dec 2026): **Kith.town** is the site, the campaign hub at kith.town;
  **The Kith Framework** is the framework, the `@kithtown/*` packages shown at dev.kith.town. This
  brand (the mark, the sign) is the site's. Never call the framework Kith.town in anything a person reads.

- The brand is **Kith.town**, always spelled that way: capital K, the dot, lowercase "town".
  Never "Kith" on its own in anything a person reads (pages, emails, the bot, labels, "Powered by").
  Code identifiers can stay `kith`.
- Say it "Kith Town". The dot is written, not spoken.

## The mark

The round table: a ring (the table) with six people round it, each a head over shoulders. The
GM sits at the north seat in ember; the five players are in ink.

| File | Use |
| --- | --- |
| `kith-mark-<treatment>.svg` | 25px and up |
| `kith-mark-small-<treatment>.svg` | 24px and under: heads only, a heavier ring, no shoulders |

- The GM always sits at the north seat. Never rotate the mark.
- In an icon, the mark can fill up to about 90% of a round crop. Android maskable icons are the
  one exception: keep the art inside the middle 80%.

## The wordmark

The Kith.town sign: KITH and TOWN punched through an enamel street plate. In the long sign the table sits between
the words as the dot, a third taller than the letters, with an even gap to either side. The
letters and the table's players are holes, so whatever is behind the plate shows through them
(cut-outs are always transparent).

| File | Use |
| --- | --- |
| `kith-wordmark-<treatment>.svg` | headers, the front page, banners, social cards |
| `kith-wordmark-small-<treatment>.svg` | under about 40px tall: no inline border or screws, the table in its small cut |
| `kith-wordmark-line-*`, `kith-wordmark-small-line-*`, `kith-stacked-line-*` | no plate: border, screws, letters and table drawn in the ink, so the sign takes the colour of the bar it sits on. The site header uses `kith-wordmark-small-line` (Jrvs, Dec 16) |
| `kith-icon-plate-<coal\|paper\|ember>.svg` | the app icon (default): the sign's frame (line style, no screws) round the table, the ground filling the frame only, transparent outside it. `icon-512/192.png` are the coal plate |
| `kith-icon-<treatment>.svg` | the same icon with no ground at all, fully transparent |
| `kith-icon-tile-<coal\|paper\|ember>.svg` | full-bleed ground, for `apple-touch-icon.png` only: iOS paints transparent corners black |
| `kith-icon-frame-*` | the frame alone. A game site puts its own mark inside it for its icon, so every icon in the family reads as one set |
| `kith-stacked-<treatment>.svg` | where the long sign is too wide: the table on the left, KITH. stacked over TOWN, on the same plate |
| `kith-*-currentcolor.svg` | one colour, painted with `currentColor` |
| `kith-*-auto.svg` | coal colours, switching to paper colours under `prefers-color-scheme: light` |

The footer stamp (`<st-kithtown-stamp>` in `@kithtown/ui`) is the small wordmark in one colour.

## Treatments

Every mark, wordmark and stacked sign comes in six treatments, like the pattern:

| Treatment | Ground | Plate / players | Table / GM |
| --- | --- | --- | --- |
| `coal` (default, dark) | `#160f0b` | `#fff6ec` | `#ff6a2b` |
| `paper` (light mode) | `#fbf4ea` | `#22160f` | `#d9541a` |
| `ember` | `#ff6a2b` | `#160f0b` | `#fff6ec` |
| `brass` (one colour) | `#31241c` | `#f3c35c` | same |
| `black` (one colour) | `#ffffff` | `#000000` | same |
| `white` (one colour) | `#160f0b` | `#ffffff` | same |

The SVGs carry no ground: put them on the ground their row names.

## Colour: Lantern, hotter

Dark is the default; light mode is required wherever a person can pick it.

| Role | Dark | Light |
| --- | --- | --- |
| Ground | `#1f1610` | `#f6ecdd` |
| Raised (panels, cards) | `#32251c` | `#fffdf9` |
| Bar (Kith.town's header and footer) | `#261b15` | `#ecdcc6` |
| Panel (raised again: picked, hovered) | `#3c2d23` | `#e9d9c4` |
| Line | `#5a4638` | `#dcc7ae` |
| Line round a field or a button | `#a08a78` | `#8b7462` |
| Ink | `#fff6ec` | `#22160f` |
| Muted ink | `#cdbcad` | `#6b5547` |
| Ember (brand) | `#ff6a2b` | `#d9541a` |
| Brass (who runs a game, highlights) | `#f3c35c` | `#a06f12` |
| On ember | `#160f0b` | `#ffffff` |

- Ember is the one hot colour. Use it for the lit table, the main button, the page you are on,
  counts, links and a word of emphasis, never for large fills of text. A picked view or a state
  is not hot: a quiet fill, with an ember line under a picked view (Jrvs, 22 Dec 2026).
- Brass marks the person who runs a game everywhere in the interface, and small highlights. The
  GM is ember only inside the mark and the pattern.
- In, Maybe and Out keep their own greens, yellows and reds, on the buttons too.
- One red fill, `#c8322a`: stopping the game, and saying yes to calling something off.

## Type

Unchanged: Schibsted Grotesk for headings, Hanken Grotesk for body text, Bricolage Grotesque for
small labels, Spline Sans Mono for code. Sentence case everywhere. The wordmark is drawn, so it
never needs a font.

## The pattern: shared seats

A lattice of tables where neighbouring tables share their heads, so every seat belongs to two
tables. All tables are greyed out except one, which is lit (ember ring and GM, ink players).

- `kith-pattern-coal.svg` / `kith-pattern-paper.svg`: one period of the lattice on its ground,
  to repeat as a background (`background-size` sets the scale).
- `kith-pattern-tile.svg`: the same period in black on transparent, for a CSS mask in any colour.
- Light one table at most per view, off centre, and put a mark there in its full colours,
  exactly on a table of the lattice (kith.town's front page rounds its position to the lattice
  with CSS `round()`).
- `kith-lit-table-<coal|paper|auto>.svg`: a patch of the lattice fading out round one lit
  table, for a page's art where a full ground would be too much.
- The GM sits at the north seat of every table. Never rotate the lattice.
- Greys: `#4a382c` on coal, `#e3d1bc` on paper.

## On the game sites

SalvageUnion.io, Duality.town and other sites built on the kit (the vassal sites) are their own
brands. They carry Kith.town in three places, all through `@kithtown/ui` so they follow the
brand without a copy:

1. The footer stamp, `<st-kithtown-stamp>`, one colour in the footer's ink.
2. The Kith section (`<st-campaign-card variant="member">`), which always wears Lantern.
3. "Powered by Kith.town" links, using the small wordmark or the mark.

A site may also use the mark and the pattern in its own artwork (a Discord embed footer, a
loading state, a print sheet), in one colour of its own palette, as long as the GM stays north.
It must not recolour the full-colour wordmark or put the Kith.town sign in its own header.

## Where it lives

- `brand/svg/`: every file, the source of truth.
- `apps/kith/public/brand/`: the same files, served at `https://kith.town/brand/<file>`, so other
  sites, Discord embeds and docs can link them. `make.py` writes both.
- `@kithtown/ui`: the stamp, the mark and the Lantern roles, for anything built on the kit.

## Regenerating

```bash
pip install skia-pathops fonttools
node brand/source/draw.js && python3 brand/source/make.py
```

`draw.js` draws the strokes, `make.py` outlines them into filled paths (`outline.py`) and writes
`svg/`. The kit's paths in `packages/ui/src/internal/kithtown-stamp-art.ts` come from
`brand/source/.build/brand.json`.
