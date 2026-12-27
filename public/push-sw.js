/* Service Worker push & notificationclick handlers imported by Workbox (generateSW). */

self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = typeof payload.title === 'string' && payload.title.trim()
    ? payload.title.trim()
    : 'Stella';
  const body = typeof payload.body === 'string' ? payload.body : 'Você tem uma nova atualização.';
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: payload.icon || '/pwa-192x192.png',
      badge: payload.badge || '/pwa-192x192.png',
      tag: payload.tag || data.notificationId || undefined,
      renotify: Boolean(payload.tag || data.notificationId),
      data,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification && event.notification.data && typeof event.notification.data === 'object'
    ? event.notification.data
    : {};

  const params = new URLSearchParams();
  if (typeof data.conversationId === 'string' && data.conversationId) {
    params.set('conversationId', data.conversationId);
  }
  if (typeof data.contentId === 'string' && data.contentId) {
    params.set('contentId', data.contentId);
  }
  if (typeof data.targetTab === 'string' && data.targetTab) {
    params.set('tab', data.targetTab);
  } else if (data.postId) {
    params.set('tab', 'community');
  } else if (data.groupId) {
    params.set('tab', 'groups');
  } else if (data.eventId) {
    params.set('tab', 'events');
  }

  const targetUrl = params.toString() ? `/?${params.toString()}` : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.postMessage({ type: 'NOTIFICATION_CLICK', data });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    }),
  );
});
