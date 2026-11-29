/* 离线缓存：应用外壳走“先网络、断网用缓存”，识别条码用的库走“先缓存”。数据接口一律不缓存。 */
const V = 'kcal-v10';
const SHELL = ['./', 'index.html', 'i18n.js', 'app.js', 'body.js', 'fx.js', 'fonts/Lora-latin.woff', 'fonts/InterNum-Black.woff', 'fonts/InterNum-Bold.woff', 'body.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (/(^|\.)(jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)$/.test(url.hostname)) { // 条码识别库和它的 wasm 文件
    e.respondWith(caches.open(V).then(async c => (await c.match(req)) || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; })));
    return;
  }
  if (url.origin !== location.origin) return; // GitHub、Open Food Facts、USDA 直接走网络
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); } return r; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
