// Retired console (2026-11-30): a worker that removes itself. An installed copy
// fetches this on its next update check, takes over, clears every cache and
// unregisters, so the old app stops being served from the device's cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const k of await caches.keys()) await caches.delete(k);
      await self.registration.unregister();
      for (const c of await self.clients.matchAll({ type: "window" })) c.navigate("../gymos/");
    })(),
  );
});
