/* Offline snapshot: public website only. No customer portal or Firebase data. */
const CACHE = 'jai-ekta-sangh-v4-offline';
const SCOPE = self.registration.scope;
const absolute = path => new URL(path, SCOPE).href;
const PUBLIC_PAGES = [
  './', './index.html', './index-en.html',
  './faq.html', './faq-en.html',
  './privacy.html', './privacy-en.html',
  './install.html', './install-en.html',
  './offline.html', './offline-en.html'
];
const PUBLIC_ASSETS = [
  './styles.css?v=3', './app.js?v=3', './app-en.js?v=1',
  './language-preference.js?v=1', './public-offline.js?v=1', './offline.css?v=1',
  './manifest.webmanifest', './logo.png', './icon-192.png', './icon-512.png',
  './assets/registration-preview.png', './assets/registration-certificate.pdf',
  './assets/website-qr.png', './assets/subjects.webp'
];
const PAGE_URLS = new Map(PUBLIC_PAGES.map(path => [new URL(path, SCOPE).pathname, absolute(path)]));
const ASSET_URLS = new Set(PUBLIC_ASSETS.map(absolute));
const ALL = [...PUBLIC_PAGES, ...PUBLIC_ASSETS].map(absolute);

self.addEventListener('install', event => {
  // Fail installation if the whole public snapshot cannot be downloaded;
  // the previous worker remains active until a complete update is available.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ALL.map(url => new Request(url, {cache:'reload', credentials:'omit'})));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('jai-ekta-sangh-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

function genericFallback(english) {
  const body = english
    ? '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>JAI EKTA SANGH</title><h1>Connection needed</h1><p>Connect to the internet and reopen the page.</p><p><a href="/index-en.html">Public website</a></p></html>'
    : '<!doctype html><html lang="hi"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>JAI EKTA SANGH</title><h1>इंटरनेट कनेक्शन चाहिए</h1><p>इंटरनेट आने पर पेज फिर खोलें।</p><p><a href="/">मुख्य वेबसाइट</a></p></html>';
  return new Response(body, {status:503, headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}});
}
async function fallbackPage(requestURL) {
  const english = /-en\.html$/i.test(requestURL.pathname);
  try {
    const cache = await caches.open(CACHE);
    // A cached copy is served only for an explicit public-page path.
    const key = PAGE_URLS.get(requestURL.pathname);
    if (key) {
      const saved = await cache.match(key);
      if (saved) {
        const markup = await saved.text();
        return new Response(markup.replace('<!-- OFFLINE_CACHE_MARKER -->','<meta name="offline-cache" content="true">'), {
          headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
        });
      }
    }
    // Customer login and other nonpublic navigations NEVER return cached account content.
    const fallback = await cache.match(absolute(english ? './offline-en.html' : './offline.html'));
    if (fallback) return new Response(await fallback.text(),{
      status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}
    });
  } catch { /* The public cache may have been evicted. */ }
  return genericFallback(english);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(SCOPE)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => {
      // Allow a direct navigation to an explicitly public asset (for example a PDF).
      if (ASSET_URLS.has(url.href)) {
        try {
          const saved = await (await caches.open(CACHE)).match(request);
          if (saved) return saved;
        } catch { /* Fall back to the connection message. */ }
      }
      return fallbackPage(url);
    }));
    return;
  }
  // Exact allowlist, including version query strings. Nothing else is cached.
  if (ASSET_URLS.has(url.href)) {
    event.respondWith((async () => {
      try {
        const cached = await (await caches.open(CACHE)).match(request);
        if (cached) return cached;
      } catch { /* Network remains available as a fallback. */ }
      return fetch(request);
    })());
  }
});
