/* Bohemia OS : garde l'écran « Terrain hors connexion » sur le téléphone pour l'ouvrir en mode avion. */
const CACHE = "bohemia-terrain-v1";
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.add("/hors-ligne")).catch(() => null)); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(self.clients.claim()); });
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Fichiers de l'application (ne changent jamais) : téléphone d'abord
  if (url.pathname.startsWith("/_next/static/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })));
    return;
  }
  // Pages : réseau d'abord ; sans réseau, l'écran hors connexion
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).then((res) => {
      if (url.pathname === "/hors-ligne" && res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put("/hors-ligne", copy)); }
      return res;
    }).catch(() => caches.match("/hors-ligne", { ignoreSearch: true }).then((hit) => hit || new Response("Hors connexion", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }))));
  }
});
