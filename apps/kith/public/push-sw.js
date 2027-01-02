/**
 * Shows Kith.town's notifications (web/src/notices.ts registers it, src/notify/push-devices.ts sends
 * them). No page is in its scope and it keeps nothing: a campaign's own worker is game-sw.js.
 */
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('push', event => {
  let notice = {}
  try {
    notice = event.data?.json() ?? {}
  } catch {
    // A browser wants something shown for each one it is handed.
  }
  event.waitUntil(
    self.registration.showNotification(notice.title ?? 'Kith.town', {
      body: notice.body ?? 'There’s something in your Inbox.',
      icon: '/icon-192.png',
      data: { path: notice.path ?? '/inbox' }
    })
  )
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const url = new URL(event.notification.data?.path ?? '/inbox', self.location.origin)
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      // A page that is up already on it; any other may have writing in it, so it is left alone.
      const there = open.find(client => client.url === url.href)
      if (there) return there.focus()
      return self.clients.openWindow(url.href)
    })()
  )
})
