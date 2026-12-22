import type { TemplateResult } from 'lit'

/** One state of an element, as a site would write it. */
export interface Specimen {
  /** What it shows, for the test's report. */
  readonly state: string
  readonly markup: TemplateResult
  /**
   * Where it stands. `main` (the default) puts it in a page's `<main>` under an
   * `<h1>`; `after` puts it after that `<main>` (a footer, a toaster);
   * `page` gives it the whole body, for an element that is the page.
   */
  readonly place?: 'main' | 'after' | 'page'
  /** Puts it in the state an attribute cannot (a tooltip hovered, a notice posted). */
  readonly act?: (element: HTMLElement) => void
}

/** Each element's states, by tag. */
export type Specimens = Readonly<Record<`st-${string}`, readonly Specimen[]>>
