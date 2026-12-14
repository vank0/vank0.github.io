/* Push handling, imported into the generated service worker.
 *
 * Lives here rather than in a custom `sw.ts` because vite-plugin-pwa is on the
 * `generateSW` strategy: workbox builds the worker and `workbox.importScripts`
 * is its documented hook for exactly this ("such as a push event listener").
 * Switching to `injectManifest` to own the whole file would mean re-authoring
 * the precache and runtime-caching config that already works.
 *
 * The push carries an ENCRYPTED discriminator and nothing else — see
 * supabase/functions/_shared/aes128gcm.ts. `{"k":"rest"}` is two bytes of
 * meaning; the words live here, so nothing about the user's training reaches
 * Apple's or Google's push service even in ciphertext. The cost is that this
 * file holds the copy, and a service worker cannot reach the app's i18n bundle,
 * so the strings are duplicated for the two shipped locales and chosen from the
 * tag the client stored at subscribe time.
 *
 * One kind names things: `todo` (a habit, supplement or medicine at its hour)
 * carries ids, and the names are this device's own list (todoBody below).
 *
 * The copy is therefore PARAMETER-FREE by construction. Naming the routine
 * would mean either sending it (which the encryption makes safe but the privacy
 * rule declines) or two raw IndexedDB reads from a file no type-checker covers,
 * where a rename in db.ts breaks the reminder silently at 6am.
 */

/**
 * Bumped whenever this file's PUSH behaviour changes in a way the page needs to
 * know about. `PUSH_SW_EXPECTED` in shared/lib/push.ts must match.
 *
 * It exists because vite-plugin-pwa is on `registerType: "prompt"`: an installed
 * app keeps running the OLD worker until its owner accepts the update banner.
 * Version 1 returned WITHOUT showing anything whenever a window was visible —
 * so on a device that has not updated, a test notification fired from the
 * Settings screen could not possibly appear, no matter how healthy the rest of
 * the chain was. The page pings for this number before sending, so the answer
 * is "your device is running an older version" instead of silence.
 */
const PUSH_SW_VERSION = 7;

const PUSH_COPY = {
  en: {
    rest: { title: "Rest over", body: "Next set." },
    plan: { title: "Workout time", body: "Your scheduled workout starts now." },
    leave: { title: "Time to leave", body: "Leave now to get there for your workout." },
    desk: { title: "A 2-minute reset", body: "You've been at the desk a while: neck, eyes, a breath." },
    bed: { title: "Bedtime in 30 minutes", body: "Sleep mode: the evening habits, a breath, lights out." },
    test: { title: "Notifications are working", body: "This is what a rest alert will look like." },
    call: { title: "You are being called", body: "An athlete is calling you. Open the board." },
    alarm: { title: "Pulse alarm", body: "An athlete's pulse is very high. Open the board." },
    todo: { title: "It's time", body: "Something you asked to be reminded of." },
  },
  bg: {
    rest: { title: "Почивката свърши", body: "Следваща серия." },
    plan: { title: "Време за тренировка", body: "Планираната тренировка започва сега." },
    leave: { title: "Време е да тръгваш", body: "Тръгни сега, за да стигнеш за тренировката." },
    desk: { title: "Ресет за 2 минути", body: "Отдавна си на бюрото: врат, очи, едно издишване." },
    bed: { title: "След 30 минути е време за лягане", body: "Режим сън: вечерните навици, едно дишане и гасене." },
    test: { title: "Известията работят", body: "Така ще изглежда сигналът за края на почивката." },
    call: { title: "Викат те", body: "Трениращ те вика. Отвори таблото." },
    alarm: { title: "Тревога за пулс", body: "Пулсът на трениращ е много висок. Отвори таблото." },
    todo: { title: "Време е", body: "За нещо, за което искаше напомняне." },
  },
};

/** Where each kind belongs. The schedule is a TAB of Progress, not a route of
 *  its own — a guessed /client/schedule hits the catch-all and lands on Today. */
const PUSH_URL = {
  rest: "./#/client",
  plan: "./#/client/progress?tab=history",
  leave: "./#/client/progress?tab=history",
  desk: "./#/client",
  bed: "./#/client",
  test: "./#/client",
  todo: "./#/client/habits", // only doses in it: the pill box
  call: "./coach.html",
  alarm: "./coach.html",
};

/**
 * A trainer's kinds (push-call) belong to FORTIVS Doctore, coach.html — a
 * second app under the same worker. For them only Doctore's windows count as
 * "looking" and only Doctore's window is focused; for every other kind
 * Doctore's windows count for nothing (a trainer's board open on the same phone
 * must not silence the trainer's own rest alert).
 */
const COACH_KINDS = ["call", "alarm"];
const forKind = (list, coach) => list.filter((c) => c.url.includes("coach.html") === coach);

/**
 * This app's own windows, and only this app's.
 *
 * `matchAll` returns every SAME-ORIGIN window, and `includeUncontrolled` widens
 * that to clients outside this worker's scope. One origin here serves /gymos/,
 * /gymos-coach/ and /gymos-gym/, plus every other PWA on vank0.github.io and the
 * previous /fortivs/ build that installed devices still hold. Unfiltered, an open
 * coach tab counted as "the user is looking at this", which silenced the rest
 * alert the whole feature exists for — and a notification tap focused whichever
 * of those apps was most recently used and then gave up.
 */
const ownWindows = (list) => list.filter((c) => c.url.startsWith(self.registration.scope));

/** The locale the app was in when it last stored one; falls back to English. */
async function pushLocale() {
  try {
    const cache = await caches.open("fortivs-push-prefs");
    const res = await cache.match("locale");
    const tag = res ? await res.text() : "en";
    return PUSH_COPY[tag] ? tag : "en";
  } catch {
    return "en";
  }
}

/** What a reminder is for, when this device has no name for it (a new phone, or
 *  the box is closed). A medicine is never named: anyone can read a lock screen. */
const TODO_WORDS = {
  en: { habit: "A habit", dose: "Something from the pill box", med: "A medicine" },
  bg: { habit: "Навик", dose: "Нещо от кутията", med: "Лекарство" },
};
const isDose = (id) => id.includes("#");

/** The ids in a `todo` push: a habit's id, or a dose key ("…#d", "…#1"). */
function todoIds(event) {
  try {
    const ids = event.data.json().ids;
    return Array.isArray(ids) ? ids.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** "Water · Magnesium · A medicine", from the id → name list the app keeps in
 *  the cache (shared/lib/reminders.ts; `true` = a medicine). */
async function todoBody(ids, locale) {
  let names = {};
  try {
    const res = await (await caches.open("fortivs-push-prefs")).match("names");
    if (res) names = (await res.json()) || {};
  } catch {
    /* no list: the plain words */
  }
  const w = TODO_WORDS[locale];
  const named = ids.map((id) => (names[id] === true ? w.med : typeof names[id] === "string" ? names[id] : isDose(id) ? w.dose : w.habit));
  return [...new Set(named)].join(" · ");
}

/** The kind, from the encrypted payload. Defaults to `rest` so a push from an
 *  older sender (or a malformed body) still says something true — that was the
 *  only kind before payloads existed. */
function pushKind(event) {
  try {
    const k = event.data && event.data.json().k;
    return PUSH_COPY.en[k] ? k : "rest";
  } catch {
    return "rest";
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      const kind = pushKind(event);
      const coach = COACH_KINDS.includes(kind);
      const locale = await pushLocale();
      const ids = kind === "todo" ? todoIds(event) : [];
      const copy = { ...PUSH_COPY[locale][kind] };
      if (ids.length) copy.body = await todoBody(ids, locale);
      let visible = false;
      try {
        const clientList = forKind(ownWindows(await self.clients.matchAll({ type: "window", includeUncontrolled: true })), coach);
        visible = clientList.some((c) => c.visibilityState === "visible");
      } catch {
        /* never let a client-list error abort showNotification (iOS 3-strike revoke rule) */
      }
      // ALWAYS show something. The old code returned silently when a window was
      // visible, on the reasoning that a notification for something you are
      // looking at is noise — but the subscription promised `userVisibleOnly`,
      // and Chrome enforces that by substituting its own "This site has been
      // updated in the background", which is strictly worse than the real
      // notification. Silent instead: it lands in the tray without buzzing a
      // phone whose owner is already looking at the timer.
      const opts = {
        body: copy.body,
        // Per kind. One shared tag made a plan reminder REPLACE a live rest
        // alert on the lock screen, and each kind wants its own
        // replace-the-previous behaviour anyway.
        // Reminders: per thing, so the 8:30 leaves an unread 8:00 where it is.
        tag: `fortivs-${[kind, ...ids].join("-")}`,
        renotify: !visible,
        // A test is the one push whose whole purpose is to be noticed, and it is
        // sent from a screen the user is looking at — the exact case the silent
        // branch exists for. Never silence it.
        silent: visible && kind !== "test",
        // a call or a pulse alarm stays until the trainer looks, and buzzes like one
        requireInteraction: coach,
        icon: coach ? "coach-192.png" : "icon-192.png",
        badge: coach ? "coach-192.png" : "icon-192.png",
        data: { url: ids.length && ids.every(isDose) ? "./#/client/nutrition?tab=supplements" : PUSH_URL[kind] || "./#/client", kind },
      };
      if (coach) opts.vibrate = [300, 120, 300, 120, 600];
      try {
        await self.registration.showNotification(copy.title, opts);
      } catch {
        // WebKit revokes the subscription after ~3 pushes that fail to display.
        // Fall back to the minimal options if any optional field is rejected.
        await self.registration.showNotification(copy.title, {
          body: copy.body,
          data: opts.data,
        });
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = data.url || "./";
  event.waitUntil(
    (async () => {
      const coach = COACH_KINDS.includes(data.kind);
      // Doctore's kinds focus Doctore (or open it) — never navigate the athlete app away
      const clientList = forKind(ownWindows(await self.clients.matchAll({ type: "window", includeUncontrolled: true })), coach);
      // Focus the app if it is already open — never open a second copy of a
      // single-page app whose workout state lives in that tab.
      for (const c of clientList) {
        if (!("focus" in c)) continue;
        try {
          await c.focus();
        } catch {
          continue; // a client that refuses focus must not end the loop
        }
        // A rest alert deliberately just focuses: the workout screen is where
        // you already were. Anything else has somewhere to go, and the old code
        // discarded `data.url` whenever any window existed — so tapping a plan
        // reminder focused whatever page happened to be open and appeared to do
        // nothing at all.
        if (data.kind && data.kind !== "rest" && !coach && "navigate" in c) {
          try {
            return await c.navigate(url);
          } catch {
            /* cross-origin or a client that refuses navigation: focus stands */
          }
        }
        return c;
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })(),
  );
});

/**
 * The user agent can retire a subscription on its own — a browser update, a
 * profile repair, an expiry — and it says so exactly once, here. Nothing
 * listened, so the endpoint in Postgres went stale, the next send got a 410, and
 * the sender then deleted the user's last subscription: push over, permanently,
 * silently.
 *
 * A worker cannot write to Postgres (the session lives in the page), so this
 * only re-subscribes. The app upserts the new endpoint on its next launch, which
 * for an installed PWA is the same day. The key comes from the event itself
 * rather than being duplicated here, so it cannot drift from the one the app
 * subscribed with.
 */
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
      if (!key) return;
      try {
        await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      } catch {
        /* the browser refused: the app re-subscribes from Settings */
      }
    })(),
  );
});

/** Who is handling pushes on this device, so the page can tell the difference
 *  between a broken chain and an app that has not updated yet. */
self.addEventListener("message", (event) => {
  const msg = event.data;
  if (!msg || msg.type !== "fortivs-push-ping") return;
  const reply = { type: "fortivs-push-pong", version: PUSH_SW_VERSION, kinds: Object.keys(PUSH_COPY.en) };
  if (event.ports && event.ports[0]) event.ports[0].postMessage(reply);
  else if (event.source) event.source.postMessage(reply);
});
