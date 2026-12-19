// The old address is retired (2026-12-19). An installed copy fetches this on its next update check,
// takes over, drops this app's caches, unregisters, and reloads its windows from the network: they get
// the farewell page (index.html beside this file). Only our caches: the origin holds other apps.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (/\/(gymos|doctore)\//.test(k) || /^(fortivs|gymlog|gymos)/.test(k)) await caches.delete(k);
      await self.registration.unregister();
      for (const c of await self.clients.matchAll({ type: "window" })) c.navigate(c.url);
    })(),
  );
});
