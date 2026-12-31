// Service worker de TRD: primero red (asi las actualizaciones llegan solas), y si no hay red usa la copia guardada.
const CACHE = "trd-v1";
const CORE = ["./", "index.html", "game.js", "net.js", "cs.js", "assets/cs_map.jpg", "touch.js", "profile.js", "lib/peerjs.min.js", "menu-bg.jpg", "icon.png", "icon-192.png", "manifest.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;   // PeerJS y demas servicios externos no se tocan
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  }).catch(() => caches.match(req)));
});
