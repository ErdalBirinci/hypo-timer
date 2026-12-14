/* sw.js - cache-first app shell with a versioned cache.
   Bump CACHE_VERSION whenever a shell file changes, then reload twice. */
'use strict';

var CACHE_VERSION = 'hypotimer-v23';
var SCOPE_URL = self.registration.scope;
var APP_URL = new URL('app.html', SCOPE_URL).href;
var LANDING_URL = new URL('index.html', SCOPE_URL).href;

var APP_SHELL = [
  './',
  './index.html',
  './landing.css',
  './landing.js',
  './landing.html',
  './app.html',
  './docs/screenshots/treating.png',
  './docs/screenshots/recheck.png',
  './docs/screenshots/summary.png',
  './styles.css',
  './core.js',
  './i18n.js',
  './storage.js',
  './audio.js',
  './ui.js',
  './app.js',
  './manifest.json',
  './icons/icon.svg',
  './icons/icon-maskable.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon-180.png',
  './icons/icon-96.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_VERSION).then(function (cache) {
      // Add files one by one so one missing asset cannot break the install.
      return Promise.all(APP_SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () {
          return null;
        });
      }));
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== CACHE_VERSION) return caches.delete(key);
        return null;
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;

  var url;
  try {
    url = new URL(request.url);
  } catch (error) {
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    var isAppShell = /\/app\.html$/.test(url.pathname);
    var isLanding = url.pathname.slice(-1) === '/' || /\/index\.html$/.test(url.pathname);

    if (isAppShell) {
      event.respondWith(
        caches.match(APP_URL, { ignoreSearch: true }).then(function (cached) {
          return cached || fetch(request).catch(function () {
            return caches.match(LANDING_URL, { ignoreSearch: true });
          });
        })
      );
      return;
    }

    if (isLanding) {
      event.respondWith(
        caches.match(LANDING_URL, { ignoreSearch: true }).then(function (cached) {
          return cached || fetch(request);
        })
      );
      return;
    }

    // tests.html and other documents must load normally, not as the app shell.
    event.respondWith(
      fetch(request).catch(function () {
        return caches.match(LANDING_URL, { ignoreSearch: true });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then(function (cached) {
      if (cached) return cached;
      return fetch(request).then(function (response) {
        if (response && response.ok && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE_VERSION).then(function (cache) {
            cache.put(request, copy).catch(function () { /* quota */ });
          });
        }
        return response;
      }).catch(function () {
        return new Response('', { status: 504, statusText: 'Offline' });
      });
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i += 1) {
        var client = clientList[i];
        if (client.url.indexOf(APP_URL) === 0 && 'focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(APP_URL);
      return null;
    })
  );
});
