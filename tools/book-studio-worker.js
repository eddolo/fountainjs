// The build supplies revision and assets. All paths are relative to the worker
// so installations under different hosting prefixes have independent caches.
const shell = new URL('book-studio.html', self.location.href);
const prefix = 'fountain-book-studio:' + shell.pathname + ':';
const cacheName = prefix + revision;
const urls = new Set(assets.map((path) => new URL(path, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetch(shell, { cache: 'reload' });
      if (
        !response.ok ||
        !(await response.clone().text()).includes('name="studio-offline-build" content="' + revision + '"')
      ) {
        throw Error('Book Studio changed during download. Try again.');
      }
      const cache = await caches.open(cacheName);
      try {
        await cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })));
        await cache.put(shell, response);
      } catch (error) {
        await caches.delete(cacheName);
        throw error;
      }
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const opensStudio =
    request.mode === 'navigate' && url.origin === shell.origin && url.pathname === shell.pathname;
  if (!opensStudio && !urls.has(url.href)) return;
  event.respondWith(
    (async () => {
      // These exact URLs identify static files from this build. Module loads
      // can send Origin even when the worker's install requests did not.
      const cached = await caches.match(opensStudio ? shell : request, { cacheName, ignoreVary: true });
      return cached ?? fetch(request);
    })()
  );
});
