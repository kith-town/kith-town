import { MODE } from './mode-options.ts'

/**
 * Light, Dark or System: the header's toggle (the kit's `st-theme-toggle`), the same as on
 * Duality.town, with System until somebody picks. The head script (vite.config.ts) sets the
 * mode before the first paint; this keeps it right after that.
 */
const root = document.documentElement
const system = matchMedia('(prefers-color-scheme: dark)')

/** What is picked, else what the device asks for, as the toggle itself reads it: some pages have no header. */
function follow(): void {
  let choice: string | null = null
  try {
    choice = localStorage.getItem(MODE.storageKey)
  } catch {
    // No storage: the device's setting.
  }
  const dark = choice === 'dark' || (choice !== 'light' && system.matches)
  root.dataset.theme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? MODE.darkColor : MODE.lightColor)
}
system.addEventListener('change', follow)
// Picked in another tab.
addEventListener('storage', event => {
  if (event.key === MODE.storageKey || event.key === null) follow()
})

/** The Lantern theme and styles.css read `data-st-mode`; the toggle writes `data-theme`, not always with an event. */
new MutationObserver(() => {
  if (root.dataset.theme) root.dataset.stMode = root.dataset.theme
}).observe(root, { attributeFilter: ['data-theme'] })
