'use strict';
/* صدقة يومية — service worker */
const VERSION = 'sadqa-v1.1.44';
const SHELL = 'sadqa-shell-' + VERSION;
const RUNTIME = 'sadqa-data-' + VERSION; // versioned: old content JSONs can no longer pin a device
const AUDIO = 'hasanat-audio-v1';        // NOT versioned on purpose: keeps the user's downloaded surahs
const PRECACHE = [
    './', 'index.html', 'app.js', 'styles.css', 'manifest.webmanifest',
    'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/kaaba-header.jpg',
    'fonts/AmiriQuran.ttf',
    'data/adhkar.json', 'data/nawawi.json', 'data/asma.json', 'data/moods.json', 'data/garden.json', 'data/secrets.json', 'data/ramadan.json', 'data/stories.json', 'data/duas.json'
];
// ?v= + no-store busts any older SW's cache-first handler and the HTTP cache; stored under bare keys
const precache = async () => {
    const c = await caches.open(SHELL);
    await Promise.all(PRECACHE.map(async (u) => {
        try {
            const r = await fetch(new Request(u + '?v=' + VERSION, { cache: 'no-store' }));
            if (r && r.ok) await c.put(u, r);
        } catch (_) {}
    }));
};
self.addEventListener('install', (e) => {
    e.waitUntil(precache().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => (k.startsWith('sadqa-shell-') && k !== SHELL) || (k.startsWith('sadqa-data-') && k !== RUNTIME)).map((k) => caches.delete(k))))
            .then(() => precache())
            .then(() => self.clients.claim())
    );
});
// the page asks the new worker to take over the moment it is installed, or to refill the offline shell
self.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'SKIP_WAITING') self.skipWaiting();
    if (d.type === 'REFRESH') e.waitUntil(precache().then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET') return;
    if (url.pathname.endsWith('/sw.js')) return; // the worker script is never served from cache
    if (url.pathname.endsWith('/manifest.webmanifest')) return; // always straight to network: installed-app icon/name updates read it fresh
    if (url.search.includes('dl=1')) return; // explicit downloads go to network (app queue handles caching)
    if (url.origin === location.origin && url.pathname.includes('/audio/')) {
        // cached audio answered with proper 206 Range responses (Safari needs this); network streaming when not cached
        const key = url.pathname.slice(url.pathname.indexOf('/audio/') + 1);
        e.respondWith((async () => {
            const c = await caches.open(AUDIO);
            const hit = await c.match(key);
            if (!hit) return fetch(e.request);
            const range = e.request.headers.get('range');
            const blob = await hit.blob();
            const size = blob.size, type = 'audio/mpeg';
            if (!range) return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
            const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
            let start = m[1] ? parseInt(m[1], 10) : 0;
            let end = m[2] ? parseInt(m[2], 10) : size - 1;
            if (!m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
            if (start >= size || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
            end = Math.min(end, size - 1);
            return new Response(blob.slice(start, end + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes' } });
        })());
        return;
    }
    if (url.origin === location.origin && url.pathname.startsWith('/data/')) {
        // content JSONs: served from this version's shell precache, else network then cached in the versioned runtime cache
        e.respondWith(
            caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {
                if (resp.ok) { const cl = resp.clone(); caches.open(RUNTIME).then((c) => c.put(e.request, cl)); }
                return resp;
            }))
        );
        return;
    }
    if (url.origin === location.origin) {
        // shell: stale-while-revalidate so a fully-preloaded device opens with ZERO data and no wait,
        // while the newest bytes are pulled in the background; a VERSION bump swaps the shell and the page reloads once
        const pathKey = url.pathname === '/' ? './' : url.pathname.replace(/^\//, '');
        const fromCache = () => caches.match(e.request).then((hit) => hit || caches.match(pathKey));
        const refresh = fetch(e.request, { cache: 'no-cache' }).then((resp) => {
            if (resp && resp.ok) { const cl = resp.clone(); caches.open(SHELL).then((c) => c.put(pathKey, cl)); }
            return resp;
        });
        e.waitUntil(refresh.catch(() => {}));
        e.respondWith(fromCache().then((hit) => hit || refresh));
        return;
    }
});
'use strict';
/* صدقة يومية — service worker */
const VERSION = 'sadqa-v1.1.43';
const SHELL = 'sadqa-shell-' + VERSION;
const RUNTIME = 'sadqa-data-' + VERSION; // versioned: old content JSONs can no longer pin a device
const AUDIO = 'hasanat-audio-v1';        // NOT versioned on purpose: keeps the user's downloaded surahs
const PRECACHE = [
    './', 'index.html', 'app.js', 'styles.css', 'manifest.webmanifest',
    'icons/favicon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/kaaba-header.jpg',
    'fonts/AmiriQuran.ttf',
    'data/adhkar.json', 'data/nawawi.json', 'data/asma.json', 'data/moods.json', 'data/garden.json', 'data/secrets.json', 'data/ramadan.json', 'data/stories.json', 'data/duas.json'
];
// ?v= + no-store busts any older SW's cache-first handler and the HTTP cache; stored under bare keys
const precache = async () => {
    const c = await caches.open(SHELL);
    await Promise.all(PRECACHE.map(async (u) => {
        try {
            const r = await fetch(new Request(u + '?v=' + VERSION, { cache: 'no-store' }));
            if (r && r.ok) await c.put(u, r);
        } catch (_) {}
    }));
};
self.addEventListener('install', (e) => {
    e.waitUntil(precache().then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => (k.startsWith('sadqa-shell-') && k !== SHELL) || (k.startsWith('sadqa-data-') && k !== RUNTIME)).map((k) => caches.delete(k))))
            .then(() => precache())
            .then(() => self.clients.claim())
    );
});
// the page asks the new worker to take over the moment it is installed, or to refill the offline shell
self.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'SKIP_WAITING') self.skipWaiting();
    if (d.type === 'REFRESH') e.waitUntil(precache().then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (e.request.method !== 'GET') return;
    if (url.pathname.endsWith('/sw.js')) return; // the worker script is never served from cache
    if (url.pathname.endsWith('/manifest.webmanifest')) return; // always straight to network: installed-app icon/name updates read it fresh
    if (url.search.includes('dl=1')) return; // explicit downloads go to network (app queue handles caching)
    if (url.origin === location.origin && url.pathname.includes('/audio/')) {
        // cached audio answered with proper 206 Range responses (Safari needs this); network streaming when not cached
        const key = url.pathname.slice(url.pathname.indexOf('/audio/') + 1);
        e.respondWith((async () => {
            const c = await caches.open(AUDIO);
            const hit = await c.match(key);
            if (!hit) return fetch(e.request);
            const range = e.request.headers.get('range');
            const blob = await hit.blob();
            const size = blob.size, type = 'audio/mpeg';
            if (!range) return new Response(blob, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' } });
            const m = /bytes=(\d*)-(\d*)/.exec(range) || [];
            let start = m[1] ? parseInt(m[1], 10) : 0;
            let end = m[2] ? parseInt(m[2], 10) : size - 1;
            if (!m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
            if (start >= size || end < start) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
            end = Math.min(end, size - 1);
            return new Response(blob.slice(start, end + 1), { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': 'bytes ' + start + '-' + end + '/' + size, 'Accept-Ranges': 'bytes' } });
        })());
        return;
    }
    if (url.origin === location.origin && url.pathname.startsWith('/data/')) {
        // content JSONs: served from this version's shell precache, else network then cached in the versioned runtime cache
        e.respondWith(
            caches.match(e.request).then((hit) => hit || fetch(e.request).then((resp) => {
                if (resp.ok) { const cl = resp.clone(); caches.open(RUNTIME).then((c) => c.put(e.request, cl)); }
                return resp;
            }))
        );
        return;
    }
    if (url.origin === location.origin) {
        // shell: stale-while-revalidate so a fully-preloaded device opens with ZERO data and no wait,
        // while the newest bytes are pulled in the background; a VERSION bump swaps the shell and the page reloads once
        const pathKey = url.pathname === '/' ? './' : url.pathname.replace(/^\//, '');
        const fromCache = () => caches.match(e.request).then((hit) => hit || caches.match(pathKey));
        const refresh = fetch(e.request, { cache: 'no-cache' }).then((resp) => {
            if (resp && resp.ok) { const cl = resp.clone(); caches.open(SHELL).then((c) => c.put(pathKey, cl)); }
            return resp;
        });
        e.waitUntil(refresh.catch(() => {}));
        e.respondWith(fromCache().then((hit) => hit || refresh));
        return;
    }
});
