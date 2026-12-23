import { useState } from 'react'

/** First on every page: past the header and the dashboard's list, to what the page is about. */
export function SkipLink() {
  const [on, setOn] = useState(false)
  return (
    <button
      type="button"
      className={on ? 'btn skip-link' : 'visually-hidden'}
      onFocus={() => setOn(true)}
      onBlur={() => setOn(false)}
      onClick={() => {
        // The slideshow and a game's page signed out have no main of their own.
        const content = document.querySelector<HTMLElement>('main, .show-slides')
        if (!content) return
        content.tabIndex = -1
        content.focus()
      }}
    >
      Skip to content
    </button>
  )
}
