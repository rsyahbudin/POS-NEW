import { useCallback, useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { useRealtime } from '@/hooks/use-realtime';
import { loadStationCfg, servePrintQueue } from '@/lib/print-queue';
import type { QueuePrinter } from '@/lib/print-queue';

/** Lets the cashier / waiter screen print the queue of this device's printers, so nobody has to stay on Stasiun Cetak. */
export function DevicePrinting({
    outletId,
    printers,
}: {
    outletId: number;
    printers: QueuePrinter[];
}) {
    const busy = useRef(false);

    const serve = useCallback(async () => {
        if (busy.current) {
            return;
        }

        busy.current = true;

        try {
            await servePrintQueue(printers, loadStationCfg(), (message) =>
                toast.error(`Gagal mencetak: ${message}`, {
                    id: 'device-print',
                }),
            );
        } catch {
            // network hiccup; the next poll retries
        } finally {
            busy.current = false;
        }
    }, [printers]);

    useRealtime(
        [
            {
                channel: `outlet.${outletId}.print`,
                events: ['PrintJobCreated'],
            },
        ],
        () => void serve(),
        () => void serve(),
    );

    useEffect(() => {
        void serve();
        const id = window.setInterval(() => void serve(), 4000);

        return () => window.clearInterval(id);
    }, [serve]);

    return null;
}
