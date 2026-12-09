self.addEventListener("install", event => event.waitUntil(
  caches.open("vook-shell-v6").then(cache => cache.addAll(["/app", "/app.js", "/commerce-ui.js", "/rh-ui.js", "/scan.js", "/experience.js", "/audio/vook-elevate.mp3", "/gigs-ui.js", "/vook-logo.png", "/style.css", "/icon.svg", "/manifest.webmanifest"]))
));
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).pathname.startsWith("/api/")) return;
  event.respondWith(fetch(event.request).catch(() => caches.match(event.request).then(result => result || Response.error())));
});
