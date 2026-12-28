// First, so an error while the pages load is reported too.
import './start-observability.ts'
import './mode.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { survivesTranslation } from '@kithtown/ui/translated'
import { clearWithOtherTabs } from './drafts.ts'
import { keepUnsent } from './in-turn.ts'
import { router } from './router.tsx'
import { smoothly } from './smoothly.ts'
import '@kithtown/ui/themes/lantern.css'
import '@kithtown/ui/how-to.css'
import '@kithtown/ui/held.css'
import '@kithtown/ui/page-change.css'
import './fonts.css'
import './styles.css'

clearWithOtherTabs()
survivesTranslation()
smoothly(router)

// A change can show on any page, so whatever was read before it is read again when next opened.
// What is on screen is the change's own to read again. This runs before a change's own handlers:
// an answer they keep stays fresh.
const stale = () => {
  void queryClient.invalidateQueries({ refetchType: 'none' })
}

const queryClient: QueryClient = new QueryClient({
  mutationCache: new MutationCache({ onSuccess: stale, onError: stale }),
  defaultOptions: {
    // The data is a reading of D1 and every page says "as of"; a stale tab is
    // refetched when it is looked at again rather than on a timer.
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
    // Offline, a press fails and says so. By default it would wait in silence for the connection.
    mutations: { networkMode: 'always' }
  }
})

keepUnsent(queryClient.getMutationCache())

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
)
