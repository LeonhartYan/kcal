/* 离线缓存。
   发新版时把这里、index.html（KCAL_V 和几个 ?v=）、app.js（APP_V）里的版本号一起加一。
   页面本身每次都向服务器重新确认；脚本和样式的地址带版本号，所以页面和脚本不会一新一旧地混在一起。 */
const VER = '26', V = 'kcal-v' + VER, Q = '?v=' + VER;
const SHELL = ['./', 'i18n.js' + Q, 'app.js' + Q, 'body.js' + Q, 'fx.js' + Q, 'tag.js' + Q, 'body.css' + Q, 'fonts/Lora-latin.woff', 'fonts/InterNum-Black.woff', 'fonts/InterNum-Bold.woff', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  const cacheFirst = () => caches.open(V).then(async c => (await c.match(req)) || fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; }));
  if (/(^|\.)jsdelivr\.net$/.test(url.hostname)) return e.respondWith(cacheFirst()); // 条码识别库和它的 wasm 文件
  if (url.origin !== location.origin) return; // GitHub、Open Food Facts、USDA 直接走网络
  // 快捷指令的结果仅供页面解析，不能随导航发给静态站点或用作缓存键。
  if (req.mode === 'navigate' && ['hk', 'result', 'errorMessage'].some(k => url.searchParams.has(k)))
    return e.respondWith(caches.match('./').then(r => r || fetch('./', { cache: 'no-cache' })));
  if (url.searchParams.has('v') || /\/(fonts|icons)\//.test(url.pathname)) return e.respondWith(cacheFirst()); // 带版本号的文件、字体、图标：内容不会变
  // 其余（主要是页面本身）：先问服务器要最新的，并且不用浏览器自己的缓存；断网才用存下来的
  const fresh = req.mode === 'navigate' ? fetch(url.href, { cache: 'no-cache' }) : fetch(req, { cache: 'no-cache' });
  e.respondWith(fresh.then(r => { if (r.ok) { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); } return r; }).catch(() => caches.match(req).then(r => r || caches.match('./'))));
});
