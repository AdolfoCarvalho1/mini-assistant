// Minimal Service Worker to enable PWA installation
self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clients.claim());
});

self.addEventListener('fetch', (event) => {
  // Required to be installable, but we don't need to cache anything for now
  event.respondWith(fetch(event.request));
});
