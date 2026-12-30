/* Divyantar Web Push Service Worker (FCM compatible) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let title = 'Divyantar';
  let body = 'Your note for today is ready';
  let icon = '/pwa-192x192.png';
  let targetUrl = '/';
  let tag = 'divyantar-push';

  if (event.data) {
    try {
      const payload = event.data.json();
      const notif = payload.notification || {};
      const data = payload.data || {};
      if (typeof notif.title === 'string' && notif.title.trim()) {
        title = notif.title.trim();
      }
      if (typeof notif.body === 'string' && notif.body.trim()) {
        body = notif.body.trim();
      }
      if (typeof notif.icon === 'string' && notif.icon.trim()) {
        icon = notif.icon.trim();
      }
      if (typeof data.tag === 'string' && data.tag.trim()) {
        tag = data.tag.trim();
      }
      if (typeof data.url === 'string' && data.url.startsWith('/')) {
        targetUrl = data.url;
      } else if (payload.fcmOptions && typeof payload.fcmOptions.link === 'string') {
        targetUrl = payload.fcmOptions.link;
      }
    } catch {
      const text = event.data.text();
      if (text && text.trim()) {
        body = text.trim();
      }
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon,
      badge: '/pwa-192x192.png',
      tag,
      data: {url: targetUrl},
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({type: 'window', includeUncontrolled: true}).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          if ('navigate' in client && typeof client.navigate === 'function') {
            return client.navigate(targetUrl).then((navigated) => (navigated ? navigated.focus() : client.focus()));
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
