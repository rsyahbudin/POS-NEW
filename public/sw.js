/* Offline shell for the cashier screen. Caches the built assets and the last /pos page so the screen opens without internet.
   Only GET requests for the app's own assets and the /pos page are handled; every API call goes straight to the network. */
const VERSION = 'pos-shell-v1';
const ASSETS = `${VERSION}-assets`;
const PAGES = `${VERSION}-pages`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches
            .keys()
            .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
            .then(() => self.clients.claim()),
    );
});

async function precache() {
    const page = await caches.open(PAGES);
    const assets = await caches.open(ASSETS);
    const res = await fetch('/pos', { credentials: 'same-origin' });
    if (res.ok && res.headers.get('content-type')?.includes('text/html')) {
        await page.put('/pos', res.clone());
    }
    const manifest = await (await fetch('/build/manifest.json')).json();
    const seen = new Set();
    const walk = (key) => {
        const e = manifest[key];
        if (!e || seen.has(key)) return;
        seen.add(key);
        (e.imports || []).forEach(walk);
        (e.dynamicImports || []).forEach(walk);
    };
    ['resources/js/app.tsx', 'resources/js/pages/pos/index.tsx'].forEach(walk);
    const files = new Set();
    seen.forEach((k) => {
        const e = manifest[k];
        files.add(`/build/${e.file}`);
        (e.css || []).forEach((c) => files.add(`/build/${c}`));
    });
    await Promise.all([...files].map((u) => assets.match(u).then((hit) => hit || assets.add(u).catch(() => undefined))));
}

self.addEventListener('message', (event) => {
    if (event.data?.type === 'precache') {
        event.waitUntil(precache().catch(() => undefined));
    }
    if (event.data?.type === 'clear') {
        event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
    }
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    const url = new URL(req.url);
    if (req.method !== 'GET' || url.origin !== self.location.origin) return;

    // the cashier page: network first, last good copy when offline
    if (req.mode === 'navigate' && url.pathname === '/pos') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    if (res.ok) caches.open(PAGES).then((c) => c.put('/pos', res.clone()));
                    return res;
                })
                .catch(() => caches.match('/pos').then((hit) => hit || Response.error())),
        );
        return;
    }

    // hashed build files never change, so cache first
    if (url.pathname.startsWith('/build/') || url.pathname.startsWith('/fonts/')) {
        event.respondWith(
            caches.match(req).then(
                (hit) =>
                    hit ||
                    fetch(req).then((res) => {
                        if (res.ok) caches.open(ASSETS).then((c) => c.put(req, res.clone()));
                        return res;
                    }),
            ),
        );
    }
});
