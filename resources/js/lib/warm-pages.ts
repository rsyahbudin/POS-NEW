type Loader = () => Promise<unknown>;

/** Page folders that a signed-in staff member never needs to open from the app shell. */
const SKIP = ['./pages/qr/', './pages/receipt/', './pages/auth/'];

/** `navigator.connection` is not in the DOM typings yet. */
type Connection = { saveData?: boolean; effectiveType?: string };

function saving(): boolean {
    const c = (navigator as Navigator & { connection?: Connection }).connection;

    return !!c && (!!c.saveData || /(^|-)2g$/.test(c.effectiveType ?? ''));
}

/**
 * Downloads the page chunks in the background once the first page is up, two at a time and only while the browser is
 * idle. A visit then finds its page code already cached instead of fetching it after the server has answered, which
 * is the pause between the progress bar finishing and the new page showing.
 */
export function warmPages(pages: Record<string, Loader>): void {
    if (saving()) {
        return;
    }

    const queue = Object.entries(pages)
        .filter(([path]) => !SKIP.some((s) => path.startsWith(s)))
        .map(([, load]) => load);
    const idle = (cb: () => void) => {
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(cb, { timeout: 3000 });
        } else {
            setTimeout(cb, 1500);
        }
    };

    const next = () => {
        const load = queue.shift();

        if (!load) {
            return;
        }

        void load()
            .catch(() => undefined)
            .then(() => idle(next));
    };

    const start = () => {
        idle(next);
        idle(next);
    };

    if (document.readyState === 'complete') {
        start();
    } else {
        window.addEventListener('load', start, { once: true });
    }
}
