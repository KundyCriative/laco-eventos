/* Shell estático versionado. Nunca guardar respostas de API ou dados pessoais. */
const CACHE_NAME = 'laco-events-shell-v6';
const APP_SHELL = [
  './',
  './index.html',
  './portaria.html',
  './laco-admin.html',
  './convite.html',
  './laco-ux.css',
  './manifest.json',
  './icon.svg'
];
const SHELL_PATHS = new Set(
  APP_SHELL.map((asset) => new URL(asset, self.location.href).pathname)
);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.allSettled(APP_SHELL.map((asset) => cache.add(asset)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key.startsWith('laco-events-shell-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Apenas páginas e ficheiros estáticos conhecidos entram no cache.
  // APIs, autenticação, ficheiros dinâmicos e outros caminhos ficam fora.
  if (!SHELL_PATHS.has(url.pathname)) return;

  event.respondWith((async () => {
    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') {
        const cache = await caches.open(CACHE_NAME);
        const cacheKey = new URL(url.pathname, self.location.origin).href;
        await cache.put(cacheKey, response.clone());
      }
      return response;
    } catch (error) {
      const cache = await caches.open(CACHE_NAME);
      const cacheKey = new URL(url.pathname, self.location.origin).href;
      const cached = await cache.match(cacheKey);
      if (cached) return cached;

      return new Response('Conteúdo indisponível offline. Ligue-se à internet e tente novamente.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  })());
});
