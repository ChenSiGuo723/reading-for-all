// 離線支援：頁面先連網取最新版，連不上時用上次存下的版本。
// assets/ 內的程式與錄音檔名含內容雜湊，不會變動，所以直接用快取；播放過的錄音之後離線也能聽。
const CACHE = 'reading-for-all-v2';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

function store(key, response) {
  if (response.ok) {
    const copy = response.clone();
    caches.open(CACHE).then(cache => cache.put(key, copy));
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  // 錄音用 Range 請求時交給瀏覽器處理，避免快取到不完整的片段。
  if (request.headers.has('range')) return;

  if (url.pathname.includes('/assets/')) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => store(request, response))));
    return;
  }

  const key = request.mode === 'navigate' ? './index.html' : request;
  event.respondWith(
    fetch(request)
      .then(response => store(key, response))
      .catch(() => caches.match(key).then(hit => hit || caches.match('./index.html'))),
  );
});
