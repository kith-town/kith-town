import { useSyncExternalStore } from 'react'

/** A phone's width, as styles.css has it. */
const phone = window.matchMedia('(max-width: 640px)')
const watch = (changed: () => void) => {
  phone.addEventListener('change', changed)
  return () => phone.removeEventListener('change', changed)
}

/** Whether the page is a phone's width: only where what stands on it differs, not how it looks. */
export const useNarrow = () => useSyncExternalStore(watch, () => phone.matches)
