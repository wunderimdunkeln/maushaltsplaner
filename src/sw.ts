/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

declare let self: ServiceWorkerGlobalScope

// Kein skipWaiting(): Eine neue Version übernimmt erst, wenn die App komplett geschlossen war.
// Sonst würde ein Update mitten in der Nutzung die alten Programmteile löschen, und Tabs,
// die erst später geladen werden (Rezepte, Kosten …), könnten nicht mehr nachgeladen werden.
clientsClaim()
cleanupOutdatedCaches()
precacheAndRoute(self.__WB_MANIFEST)

// Push-Nachrichten (über Firebase Cloud Messaging) anzeigen
self.addEventListener('push', (event) => {
  let data: Record<string, string> = {}
  try {
    const payload = event.data?.json() ?? {}
    data = payload.data ?? payload.notification ?? payload
  } catch {
    data = { body: event.data?.text() ?? '' }
  }
  event.waitUntil(
    self.registration.showNotification(data.title ?? 'Maushaltsplaner', {
      body: data.body ?? '',
      icon: '/icon-192-v3.png',
      badge: '/badge-96.png',
      data: { url: data.url ?? '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data?.url as string) ?? '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins[0]
      // Offenes App-Fenster auf den passenden Tab bringen (z. B. #rezepte)
      if (win) return win.focus().then((w) => (url.includes('#') ? w.navigate(url).catch(() => w) : w))
      return self.clients.openWindow(url)
    }),
  )
})

// Die App bittet beim Start darum, eine wartende neue Version sofort zu übernehmen
self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})
