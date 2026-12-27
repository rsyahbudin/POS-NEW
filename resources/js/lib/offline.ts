import { api } from '@/lib/api';

/** An emergency cash sale rung up while the internet was down, waiting to be sent to the server. */
export type OfflineSale = {
    uuid: string;
    offline_at: string;
    customer_name: string | null;
    tendered: number;
    /** What the cashier saw and printed; the server prices again and flags a difference. */
    total: number;
    items: {
        product_id: number;
        variant_id: number | null;
        qty: number;
        name: string;
        price: number;
    }[];
    error?: string;
};

const KEY = 'pos.offline.queue.v1';
const EVENT = 'pos-offline-queue';

export function queue(): OfflineSale[] {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? '[]') as OfflineSale[];
    } catch {
        return [];
    }
}

function save(list: OfflineSale[]): void {
    localStorage.setItem(KEY, JSON.stringify(list));
    window.dispatchEvent(new Event(EVENT));
}

export function enqueue(sale: OfflineSale): void {
    save([...queue(), sale]);
}

export function onQueueChange(fn: () => void): () => void {
    window.addEventListener(EVENT, fn);

    return () => window.removeEventListener(EVENT, fn);
}

export type SyncResult = { sent: number; failed: number; differs: number };

let running = false;

/** Sends the queue. A sale that fails (e.g. no open shift) stays queued with its message; the rest go through. */
export async function syncQueue(): Promise<SyncResult> {
    const list = queue();
    const out: SyncResult = { sent: 0, failed: 0, differs: 0 };

    if (running || list.length === 0) {
        return out;
    }

    running = true;

    try {
        const body = list.map(
            ({ uuid, offline_at, customer_name, tendered, total, items }) => ({
                uuid,
                offline_at,
                customer_name,
                tendered,
                total,
                items: items.map(({ product_id, variant_id, qty }) => ({
                    product_id,
                    variant_id,
                    qty,
                })),
            }),
        );
        const res = await api<{
            results: {
                uuid: string;
                ok: boolean;
                error?: string;
                differs?: boolean;
            }[];
        }>('POST', '/pos/offline-sales', { sales: body });
        const byId = new Map(res.results.map((r) => [r.uuid, r]));
        const left: OfflineSale[] = [];

        for (const s of list) {
            const r = byId.get(s.uuid);

            if (r?.ok) {
                out.sent++;
                out.differs += r.differs ? 1 : 0;
            } else {
                out.failed++;
                left.push({ ...s, error: r?.error ?? 'Belum terkirim' });
            }
        }

        save(left);
    } catch {
        // still offline or the server is down: keep everything and try again later
        out.failed = list.length;
    } finally {
        running = false;
    }

    return out;
}

export function registerShell(enabled: boolean): void {
    if (!('serviceWorker' in navigator)) {
        return;
    }

    if (!enabled) {
        void navigator.serviceWorker
            .getRegistrations()
            // only the offline shell (root scope); the notification worker stays
            .then((rs) =>
                rs
                    .filter((r) => new URL(r.scope).pathname === '/')
                    .forEach((r) => void r.unregister()),
            );

        return;
    }

    void navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => reg.active?.postMessage({ type: 'precache' }));
}
