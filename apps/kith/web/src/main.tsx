// First, so an error while the pages load is reported too.
import './start-observability.ts'
import './mode.ts'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { clearWithOtherTabs } from './drafts.ts'
import { router } from './router.tsx'
import '@kithtown/ui/themes/lantern.css'
import '@kithtown/ui/how-to.css'
import '@kithtown/ui/held.css'
import './fonts.css'
import './styles.css'

clearWithOtherTabs()

const queryClient = new QueryClient({
  defaultOptions: {
    // The data is a reading of D1 and every page says "as of"; a stale tab is
    // refetched when it is looked at again rather than on a timer.
    queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 },
    // Offline, a press fails and says so. By default it would wait in silence for the connection.
    mutations: { networkMode: 'always' }
  }
})

const root = document.getElementById('root')
if (!root) throw new Error('index.html has no #root')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
)
