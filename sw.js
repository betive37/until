// 오프라인 캐시(Service Worker): 네트워크 우선, 끊기면 캐시. tools/build-exhibit.mjs가 SHELL을 이 사이트 파일로 채웠다.
'use strict';
const CACHE = 'uylg-exhibit-704119854bad';
const TIMEOUT_MS = 2500;
const SHELL = ['./','assets/fonts/Archivo-OFL.txt','assets/fonts/Archivo-Variable.subset.woff2','assets/fonts/Pretendard-Bold.subset.woff2','assets/fonts/Pretendard-LICENSE.txt','assets/fonts/Pretendard-Medium.subset.woff2','assets/fonts/Pretendard-SemiBold.subset.woff2','assets/icons/LICENSE-phosphor.txt','assets/icons/hand-pointing.svg','assets/icons/hand-tap.svg','data/local-data.js','icons/apple-touch-icon.png','icons/icon-192.png','icons/icon-512.png','index.html','manifest.json','shared/design-kit.js','src/app.js','src/artkit.js','src/band.js','src/cases.js','src/config.js','src/copy.js','src/fake.js','src/sound-spec.js','src/sound.js','src/store.js','styles/addendum.css','styles/base.css','styles/design.css','styles/fonts.css','styles/main.css','styles/theme.css','styles/ui.css'];
const OPTIONAL = [];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(SHELL);
    for (const u of OPTIONAL) { try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) await c.put(u, r); } catch (_) { /* 없으면 그만 */ } }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

function withTimeout(p, ms) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    try {
      // no-cache: always revalidate with the server, so a new deploy is seen at once instead of after the
      // static host's 10-minute browser cache (GitHub Pages max-age=600) runs out.
      const res = await withTimeout(fetch(req, { cache: 'no-cache' }), TIMEOUT_MS);
      if (res.ok) c.put(req, res.clone());
      return res;
    } catch (err) {
      // 주소 뒤 ?kiosk=1 같은 설정은 같은 페이지로 본다
      const hit = await c.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
