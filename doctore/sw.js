/* FORTIVS Doctore's own worker — scope /doctore/ (owner, 2026-12-01).
 *
 * Doctore used to live inside Gladiator's folder and so inside Gladiator's
 * scope: Gladiator's worker answered its address with Gladiator, and Android
 * opened it in Gladiator's window. Out here it is an app of its own. This worker
 * does two things: the push alerts for calls and pulse alarms (the handlers are
 * Gladiator's push-sw.js, shared — it already routes `call` / `alarm` to
 * coach.html windows), and a network-first fetch so the board is installable.
 * No offline cache: the board is live or it is nothing. `1412` is filled
 * in by scripts/deploy.sh with the build that push-sw.js belongs to, and
 * `gymos/` with Gladiator's folder (`gymos/` on Pages, empty on fortivs.app).
 */
importScripts("../gymos/push-sw.js?v=1412");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    fetch(event.request).catch(
      () =>
        new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width'><title>Doctore</title><p style='font:16px system-ui;padding:24px'>Няма връзка. Таблото работи само онлайн.</p>", {
          headers: { "Content-Type": "text/html; charset=utf-8" },
        }),
    ),
  );
});
