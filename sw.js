8617const CACHE_NAME = 'koboi-hris-v13'; // PKWT Director Signature + Role ERP Manajemen/Lain-lain + UI/UX Upgrade
const LOCAL_ASSETS = [
  './',
  './index.html',
  './mb.html',
  './frz.html',
  './employee.html',
  './style.css',
  './employee.css',
  './script.js',
  './employee.js',
  './pkwt-template.js',
  './ttd-direktur-kbi.png',
  './logokoboi.png',
  './logokoboi-icon.png',
  './logofrz.png',
  './logofrz-icon.png',
  './logomitrabelanja.png',
  './logomitrabelanja-icon.png',
  './manifest.json',
  './manifest-frz.json',
  './manifest-mb.json'
];
const EXTERNAL_ASSETS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://unpkg.com/lucide@latest'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(LOCAL_ASSETS);
      // Precache aset CDN satu per satu agar kegagalan 1 CDN tidak membatalkan instalasi SW
      await Promise.all(
        EXTERNAL_ASSETS.map((url) =>
          cache.add(url).catch((err) => console.warn('[SW] Gagal precache CDN:', url, err))
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) =>
      Promise.all(
        cacheNames.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))
      )
    ).then(() => self.clients.claim())
  );
});

// STRATEGI: Network First untuk GET aset lokal & CDN, bypass penuh untuk POST/API Supabase/ipify
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Jangan cache halaman admin atau API dinamis (Supabase REST/Functions/Storage, ipify)
  if (
    url.hostname.endsWith('.supabase.co') ||
    url.hostname === 'api.ipify.org' ||
    url.pathname.startsWith('/functions/') ||
    url.pathname.startsWith('/admin')
  ) {
    return;
  }

  // Biarkan browser mengikuti redirect Vercel (?pt=mb|frz|kbi) secara native tanpa gangguan SW
  if (
    req.mode === 'navigate' &&
    (url.pathname === '/' || url.pathname === '/index.html') &&
    url.searchParams.has('pt')
  ) {
    return;
  }

  // Navigasi halaman: Network First + fallback offline sesuai perusahaan yang tepat
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.ok && !networkRes.redirected && networkRes.type !== 'opaqueredirect') {
            const clone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => { });
          }
          return networkRes;
        })
        .catch(() => {
          const p = url.pathname.toLowerCase().replace(/\/+$/, '');
          if (p === '/mb' || p === '/mb.html') return caches.match('./mb.html');
          if (p === '/frz' || p === '/frz.html') return caches.match('./frz.html');
          if (p === '/employee.html') return caches.match('./employee.html');
          return caches.match('./index.html');
        })
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((networkRes) => {
        if (
          networkRes &&
          networkRes.ok &&
          !networkRes.redirected &&
          networkRes.type !== 'opaqueredirect' &&
          (url.origin === self.location.origin || EXTERNAL_ASSETS.includes(req.url))
        ) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => { });
        }
        return networkRes;
      })
      .catch(() =>
        // ignoreSearch: true agar script.js?v=... & style.css?v=... cocok dengan cache offline
        caches.match(req, { ignoreSearch: true })
      )
  );
});
