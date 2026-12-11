/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'

declare let self: ServiceWorkerGlobalScope

self.skipWaiting()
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
      if (win) return win.focus()
      return self.clients.openWindow(url)
    }),
  )
})
