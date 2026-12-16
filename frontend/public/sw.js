/* Root service worker fallback for development mode.
 * Production builds overwrite this file via next-pwa during `next build`.
 */
importScripts('/firebase-messaging-sw.js');

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
