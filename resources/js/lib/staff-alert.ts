/**
 * OS notification for cashier / kitchen alerts. Used only when the page is not
 * in front, because browsers stop the in-page beep once the tab or screen locks.
 */
let worker: Promise<ServiceWorkerRegistration | null> | null = null;

/** The notification worker, once it is active. Null where workers are unavailable (plain HTTP). */
function notifier(): Promise<ServiceWorkerRegistration | null> {
    if (!('serviceWorker' in navigator)) {
        return Promise.resolve(null);
    }

    worker ??= navigator.serviceWorker
        .register('/notify-sw.js', { scope: '/notify/' })
        .then(
            (registration) =>
                new Promise<ServiceWorkerRegistration | null>((resolve) => {
                    const pending =
                        registration.installing ?? registration.waiting;

                    if (registration.active || !pending) {
                        resolve(registration);

                        return;
                    }

                    pending.addEventListener('statechange', () => {
                        if (pending.state === 'activated') {
                            resolve(registration);
                        } else if (pending.state === 'redundant') {
                            resolve(null);
                        }
                    });
                }),
        )
        .catch(() => null);

    return worker;
}

export function askStaffAlerts(): void {
    if (typeof window === 'undefined' || !('Notification' in window)) {
        return;
    }

    // ready before the first order arrives
    void notifier();

    if (Notification.permission === 'default') {
        void Notification.requestPermission().catch(() => undefined);
    }
}

export function staffAlert(title: string, body: string, tag: string): void {
    if (typeof window === 'undefined') {
        return;
    }

    if (!document.hidden && document.hasFocus()) {
        return;
    }

    try {
        navigator.vibrate?.([180, 80, 180]);
    } catch {
        // vibration is optional
    }

    if (!('Notification' in window) || Notification.permission !== 'granted') {
        return;
    }

    void show(title, {
        body,
        tag,
        renotify: true,
        silent: false,
        data: { url: window.location.href },
    });
}

/** Never throws: a failed notification must not stop the caller from updating the screen. */
async function show(
    title: string,
    options: NotificationOptions & { renotify: boolean },
): Promise<void> {
    try {
        const registration = await notifier();

        if (registration) {
            await registration.showNotification(title, options);

            return;
        }

        const note = new Notification(title, options);
        note.onclick = () => {
            window.focus();
            note.close();
        };
    } catch {
        // the in-page beep and toast still ran
    }
}
