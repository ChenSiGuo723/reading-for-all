// 離線支援：頁面先連網取最新版，連不上時用上次存下的版本。
// assets/ 內的程式與錄音檔名含內容雜湊，不會變動，所以直接用快取；播放過的錄音之後離線也能聽。
const CACHE = 'reading-for-all-v4';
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

/**
 * 瀏覽器播放錄音時一律送 Range 請求（例如 bytes=0-）。快取裡只存完整的檔案：
 * 沒有就先不帶 Range 下載整個檔案存起來，再切出瀏覽器要的那一段回傳 206。
 */
async function rangeResponse(request) {
  const cache = await caches.open(CACHE);
  let full = await cache.match(request.url);
  if (!full) {
    full = await fetch(request.url);
    if (!full.ok) return full;
    await cache.put(request.url, full.clone());
  }
  const blob = await full.blob();
  const size = blob.size;
  const match = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range').trim());
  let start = 0;
  let end = size - 1;
  if (match && match[1]) {
    start = Number(match[1]);
    if (match[2]) end = Math.min(Number(match[2]), size - 1);
  } else if (match && match[2]) {
    start = Math.max(0, size - Number(match[2]));
  }
  if (!match || start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  return new Response(blob.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': full.headers.get('Content-Type') || 'audio/mpeg',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Accept-Ranges': 'bytes',
    },
  });
}

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  if (url.pathname.includes('/assets/')) {
    if (request.headers.has('range')) {
      event.respondWith(rangeResponse(request));
      return;
    }
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => store(request, response))));
    return;
  }
  if (request.headers.has('range')) return;

  // 只有網站首頁存成 index.html；直接開 offline.html 等其他頁面時各自存，不覆蓋首頁。
  const isShell = request.mode === 'navigate' && /\/(index\.html)?$/.test(url.pathname);
  const key = isShell ? './index.html' : request;
  event.respondWith(
    fetch(request)
      .then(response => store(key, response))
      .catch(() => caches.match(key).then(hit => hit || caches.match('./index.html'))),
  );
});
