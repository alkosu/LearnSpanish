// Офлайн-кэш. Приложение и course.json: сначала сеть, при отсутствии — кэш.
// Файлы тем (data/vocab, data/lessons) меняются только с новой версией: отдаём из кэша сразу и тихо обновляем.
const C = 'esp-v14';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('esp-') && k !== C).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
const put = (req, r) => { if (r && r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(req, cp)); } return r; };
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (/\/data\/(vocab|lessons)\//.test(u.pathname)) {
    e.respondWith(caches.open(C).then(c => c.match(e.request)).then(hit => {
      const net = fetch(e.request, { cache: 'no-cache' }).then(r => put(e.request, r));
      if (hit) { e.waitUntil(net.catch(() => { })); return hit; }
      return net;
    }));
    return;
  }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => put(e.request, r)).catch(() => caches.open(C).then(c => c.match(e.request))));
});
