/**
 * OS notification for cashier / kitchen alerts. Used only when the page is not
 * in front, because browsers stop the in-page beep once the tab or screen locks.
 */
export function askStaffAlerts(): void {
    if (typeof window === 'undefined' || !('Notification' in window)) {
        return;
    }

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

    const note = new Notification(title, {
        body,
        tag,
        renotify: true,
        silent: false,
    });
    note.onclick = () => {
        window.focus();
        note.close();
    };
}
