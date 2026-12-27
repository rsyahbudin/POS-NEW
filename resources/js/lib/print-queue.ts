import { api } from '@/lib/api';
import { kitchenEscPos, receiptEscPos } from '@/lib/escpos';
import type { PaperWidth, TicketData } from '@/lib/escpos';
import { printRaw } from '@/lib/print';
import type { PrintMethod } from '@/lib/print';
import type { Receipt } from '@/types/pos';

/** The queued print jobs of the printers attached to this device (set on the Stasiun Cetak page). */

export type QueuePrinter = { id: number; name: string; paper_width: number };
export type StationCfg = {
    enabled: boolean;
    method: PrintMethod;
    qz: string;
};
type Job = {
    id: number;
    printer_id: number;
    kind: string;
    reference: string | null;
    payload: Record<string, unknown>;
};
export type RecentJob = {
    id: number;
    printer_id: number;
    kind: string;
    reference: string | null;
    status: string;
    error: string | null;
};

export const STATION_KEY = 'pos.station';

export function loadStationCfg(): Record<number, StationCfg> {
    try {
        return JSON.parse(localStorage.getItem(STATION_KEY) ?? '{}');
    } catch {
        return {};
    }
}

function render(job: Job, paper: PaperWidth): string[] {
    return job.kind === 'ticket'
        ? kitchenEscPos(job.payload as unknown as TicketData, paper)
        : receiptEscPos(job.payload as unknown as Receipt, paper);
}

/** Two tabs of this browser must not print the same job: only the one holding the lock works. */
async function alone<T>(work: () => Promise<T>): Promise<T | null> {
    if (!navigator.locks) {
        return work();
    }

    return navigator.locks.request(
        'pos.print-queue',
        { ifAvailable: true },
        async (lock) => (lock ? work() : null),
    );
}

/** Prints what is waiting and reports each job back. Null when there is nothing to serve from this tab. */
export async function servePrintQueue(
    printers: QueuePrinter[],
    cfg: Record<number, StationCfg>,
    onFail?: (message: string) => void,
): Promise<{ pending: number; recent: RecentJob[] } | null> {
    const ids = printers.filter((p) => cfg[p.id]?.enabled).map((p) => p.id);

    if (ids.length === 0) {
        return null;
    }

    return alone(async () => {
        const res = await api<{ pending: Job[]; recent: RecentJob[] }>(
            'GET',
            `/print-station/jobs?printers=${ids.join(',')}`,
        );

        for (const job of res.pending) {
            const printer = printers.find((p) => p.id === job.printer_id);
            const c = cfg[job.printer_id];

            if (!printer || !c) {
                continue;
            }

            const conn = {
                method: c.method,
                qz: c.qz,
                key: String(printer.id),
            };
            const copies = Math.max(
                1,
                Number((job.payload as { copies?: number }).copies ?? 1),
            );

            try {
                for (let i = 0; i < copies; i++) {
                    await printRaw(
                        render(job, printer.paper_width as PaperWidth),
                        conn,
                    );
                }

                await api('POST', `/print-station/jobs/${job.id}/done`, {
                    ok: true,
                });
            } catch (e) {
                const message =
                    e instanceof Error
                        ? e.message.slice(0, 190)
                        : 'Gagal mencetak';
                onFail?.(message);
                await api('POST', `/print-station/jobs/${job.id}/done`, {
                    ok: false,
                    error: message,
                });
            }
        }

        return { pending: res.pending.length, recent: res.recent };
    });
}
