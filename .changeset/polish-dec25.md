---
'@kithtown/ui': minor
'@kithtown/core': minor
---

Four fixes from Kith.town's polish audit. `<st-campaign-row>` says how many seats are open in words under its squares (`seat-label`, `seats-label`, `full-label`). `<st-campaign-card>` and `<st-campaign-row>` take a `heading-level`, so a page's headings skip none. `<st-safety>`'s and `<st-field>`'s fields stand on `--st-field-ground` where a site sets it, and Safety's labels are the size of a form's. The "How to use" index's boxes use `--st-radius-lg`, the corner of a box, not a button's.

Two from Duality.town's. `readerDay` writes a calendar day in the reader's own order, for a page drawn in their browser; `longDay` stays for a page built ahead. `<st-search>` draws its focus ring inside its field, where no box around it can cut it off.

One from SalvageUnion.io's. A "How to use" topic comes in two pieces too, for a page with a side of its own: `howToArticleHtml` for the page and `howToNavHtml` for the side, where it wears the side's roles (`how-to.css`).
