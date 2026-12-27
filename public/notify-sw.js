/* Shows staff alerts as system notifications. Phone and tablet browsers refuse `new Notification()`,
   so the page asks this worker instead. It is separate from sw.js (the offline shell, which can be
   switched off) and registered on its own scope, so it controls no page and caches nothing. */
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const url = event.notification.data?.url ?? '/pos';

    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
            const open = windows.find((w) => w.url === url) ?? windows[0];

            return open ? open.focus() : self.clients.openWindow(url);
        }),
    );
});
