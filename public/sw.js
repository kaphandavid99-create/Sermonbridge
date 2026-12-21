const CACHE_NAME = "sermon-bridge-pwa-v2";
const PRECACHE_URLS = [
  "/",
  "/offline.html",
  "/logo.jpeg",
  "/brand.jpeg",
  "/sidebar-chapel.jpg",
  "/sermon-bible-hero.jpg",
  "/sermon-brick-church-hero.jpg",
  "/sermon-chapel-hero.jpg",
  "/sermon-church-tower-hero.jpg",
  "/sermon-congregation-hero.jpg",
  "/sermon-journal-hero.jpg",
  "/sermon-prayer-hero.jpg",
  "/sermon-scripture-hero.jpg",
  "/sermon-stained-glass-hero.jpg",
  "/sermon-worship-hero.jpg",
  "/pwa-192.png",
  "/pwa-512.png",
  "/pwa-maskable-512.png",
  "/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(PRECACHE_URLS);

    const homePage = await cache.match(new URL("/", self.location.origin).href);
    if (homePage) {
      const html = await homePage.clone().text();
      const assetUrls = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
        .map((match) => new URL(match[1], self.location.origin))
        .filter((url) => url.origin === self.location.origin && url.pathname.startsWith("/_next/static/"));

      await Promise.all([...new Set(assetUrls.map((url) => url.href))].map(async (url) => {
        try {
          const response = await fetch(url, { cache: "reload" });
          if (response.ok) await cache.put(url, response);
        } catch (error) {
          console.warn("Sermon Bridge could not precache an app asset.", error);
        }
      }));
    }

    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys();
    await Promise.all(cacheNames
      .filter((name) => name.startsWith("sermon-bridge-pwa-") && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

async function handleNavigation(request) {
  const url = new URL(request.url);
  const shouldCachePage = !url.pathname.startsWith("/admin") && !url.pathname.startsWith("/api");

  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic" && shouldCachePage) {
      const cache = await caches.open(CACHE_NAME);
      try {
        await cache.put(request, response.clone());
      } catch (error) {
        console.warn("Sermon Bridge could not cache this page for offline use.", error);
      }
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cachedPage = shouldCachePage ? await cache.match(request) : null;
    return cachedPage ?? await cache.match("/offline.html") ?? Response.error();
  }
}

async function handleStaticAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cachedAsset = await cache.match(request);
  if (cachedAsset) return cachedAsset;

  const response = await fetch(request);
  if (response.ok && response.type === "basic") {
    try {
      await cache.put(request, response.clone());
    } catch (error) {
      console.warn("Sermon Bridge could not cache a static asset.", error);
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  const isStaticAsset = url.pathname.startsWith("/_next/static/")
    || /\.(?:css|js|woff2?|ttf|png|jpe?g|webp|svg|ico|webmanifest)$/i.test(url.pathname);
  if (isStaticAsset) event.respondWith(handleStaticAsset(request));
});
