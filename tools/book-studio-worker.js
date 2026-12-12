// The build supplies revision and assets. All paths are relative to the worker
// so installations under different hosting prefixes have independent caches.
const shell = new URL('book-studio.html', self.location.href);
const prefix = 'fountain-book-studio:' + shell.pathname + ':';
const cacheName = prefix + revision;
const urls = new Set(assets.map((path) => new URL(path, self.location.href).href));

async function fetchShell() {
  const response = await fetch(shell, { cache: 'reload' });
  if (!response.ok ||
      !(await response.clone().text()).includes('name="studio-offline-build" content="' + revision + '"')) {
    throw Error('Book Studio changed during download. Try again.');
  }
  return response;
}

async function missingFiles(cache) {
  const present = new Set((await cache.keys()).map(request => request.url));
  return [shell.href, ...urls].filter(url => !present.has(url));
}

// An active registration can outlive individual cached files. Repair only
// this worker's own build, leaving usable offline files in place on failure.
async function verifyCopy(repair) {
  const cache = await caches.open(cacheName);
  const missing = await missingFiles(cache);
  if (!repair || !missing.length) return !missing.length;
  const response = missing.includes(shell.href) ? await fetchShell() : undefined;
  const modules = missing.filter(url => url !== shell.href);
  if (modules.length) await cache.addAll(modules.map(url => new Request(url, { cache: 'reload' })));
  if (response) await cache.put(shell, response);
  return (await missingFiles(cache)).length === 0;
}

self.addEventListener('message', event => {
  const port = event.ports[0];
  if (event.data?.type !== 'studio-offline-check' || !port) return;
  event.waitUntil(verifyCopy(event.data.repair === true).then(
    ready => port.postMessage(ready),
    () => port.postMessage(false)
  ));
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const response = await fetchShell();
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
