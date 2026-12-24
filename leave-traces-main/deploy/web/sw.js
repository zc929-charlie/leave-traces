/* 留迹 · 本地通知 Service Worker（完全免费、无需 VAPID、无需外部服务） */

const CACHE = 'liuji-static-v1';

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// 应用内通过 postMessage 触发的本地通知
self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SHOW_NOTIFICATION') {
    self.registration.showNotification(data.title || '留迹', {
      body: data.body || '',
      icon: data.icon || '/favicon.svg',
      badge: data.icon || '/favicon.svg',
      tag: data.tag || 'liuji-notice',
      data: { url: data.url || '/' },
    });
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
