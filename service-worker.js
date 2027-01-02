const CACHE_NAME = "family-finance-pwa-v185";
const APP_SHELL = [
  "./",
  "./index.html",
  "./styles.css?v=savings-transactions-popup-bottom-gap-20270102-v1",
  "./mobile-nav-touch.css?v=mobile-menu-tap-20261231-v9",
  "./mobile-header-sidebar.css?v=20261231-v3",
  "./camera-timestamp.css?v=20270102-v14",
  "./khmer-compass.css?v=20261231-v7",
  "./app.js?v=house-report-period-dashboard-template-20261224",
  "./house-construction.css?v=house-transaction-history-popups-summary-20261224",
  "./house-construction.js?v=house-transaction-history-popups-summary-20261224",
  "./camera-timestamp.js?v=20270102-v14",
  "./khmer-compass.js?v=20261231-v7",
  "./manifest.webmanifest",
  "./icons/family-finance.svg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // Bypass the browser's HTTP cache when installing a new app shell.
      .then(cache => cache.addAll(APP_SHELL.map(path => new Request(path, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("family-finance-pwa-") && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);

  // Never cache Supabase/API requests, writes, or cross-origin responses.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-cache" })
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put("./index.html", copy)));
          }
          return response;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  // Keep app code and visual assets fresh: network first, cached copy only offline.
  const isAppAsset = ["script", "style", "image", "font", "manifest"].includes(request.destination);
  if (!isAppAsset) return;

  event.respondWith(
    fetch(request, { cache: "no-cache" })
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.put(request, copy)));
        }
        return response;
      })
      .catch(() => caches.match(request, { ignoreSearch: true }))
  );
});


self.addEventListener("push", event => {
  event.waitUntil((async () => {
    let payload = {};
    try {
      payload = event.data ? event.data.json() : {};
    } catch (error) {
      payload = { body: event.data ? event.data.text() : "" };
    }

    const title = typeof payload.title === "string" && payload.title.trim()
      ? payload.title
      : "Family Finance";
    const options = {
      body: typeof payload.body === "string" && payload.body.trim()
        ? payload.body
        : "មានការជូនដំណឹងថ្មីពី Family Finance។",
      icon: "./icons/family-finance-original.jpg",
      badge: "./icons/family-finance-original.jpg",
      tag: typeof payload.tag === "string" && payload.tag
        ? payload.tag
        : "family-finance-" + Date.now(),
      renotify: true,
      requireInteraction: true,
      silent: false,
      timestamp: Date.now(),
      data: { url: payload.url || "./#dashboardView" }
    };

    try {
      // Safari requires every received push to be presented immediately.
      await self.registration.showNotification(title, options);
    } catch (error) {
      console.error("Family Finance notification display failed:", error);
      // Retry with the smallest broadly-supported option set.
      await self.registration.showNotification("Family Finance", {
        body: options.body,
        tag: options.tag,
        data: options.data,
        silent: false
      });
    }
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = new URL(event.notification.data?.url || "./#dashboardView", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async clients => {
      for (const client of clients) {
        if (new URL(client.url).origin === self.location.origin) {
          if ("navigate" in client) await client.navigate(targetUrl);
          return client.focus();
        }
      }
      return self.clients.openWindow(targetUrl);
    })
  );
});
