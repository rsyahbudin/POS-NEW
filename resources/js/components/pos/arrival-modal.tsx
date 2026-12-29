import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';

export type FloorTable = {
    id: number;
    name: string;
    area: string;
    busy: boolean;
};

/** Picking the table seats the guests and, in the same tap, sends their menu to the bar and kitchen. */
export function ArrivalModal({
    booking,
    tables,
    hasMenu,
    onClose,
}: {
    booking: { id: number; name: string; pax: number };
    tables: FloorTable[];
    hasMenu: boolean;
    onClose: () => void;
}) {
    const [chosen, setChosen] = useState<number[]>([]);
    const [busy, setBusy] = useState(false);
    const areas = [...new Set(tables.map((t) => t.area))];
    const occupied = tables.some((t) => t.busy && chosen.includes(t.id));

    return (
        <Modal
            open
            onClose={onClose}
            title={`Meja untuk ${booking.name}`}
            description={`${booking.pax} orang. Boleh pilih lebih dari satu meja.`}
        >
            {areas.map((area) => (
                <fieldset key={area} className="grid gap-2">
                    <legend className="mb-2 text-sm font-semibold">
                        {area}
                    </legend>
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                        {tables
                            .filter((t) => t.area === area)
                            .map((t) => {
                                const on = chosen.includes(t.id);

                                return (
                                    <button
                                        key={t.id}
                                        type="button"
                                        aria-pressed={on}
                                        onClick={() =>
                                            setChosen((ids) =>
                                                on
                                                    ? ids.filter(
                                                          (id) => id !== t.id,
                                                      )
                                                    : [...ids, t.id],
                                            )
                                        }
                                        className={`min-h-12 cursor-pointer rounded-xl border px-2 py-1.5 text-sm font-semibold focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none ${on ? 'border-primary bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
                                    >
                                        {t.name}
                                        {t.busy && (
                                            <span className="block text-xs font-normal text-warning">
                                                Terisi
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                    </div>
                </fieldset>
            ))}
            {occupied && (
                <p className="text-sm text-warning">
                    Meja terisi: booking ini digabung ke tagihan meja itu.
                </p>
            )}
            <Button
                className="h-12"
                disabled={!chosen.length || busy}
                onClick={() =>
                    router.post(
                        `/booking-list/dinein/${booking.id}/seat`,
                        { table_ids: chosen },
                        {
                            preserveScroll: true,
                            preserveState: true,
                            onStart: () => setBusy(true),
                            onFinish: () => {
                                setBusy(false);
                                onClose();
                            },
                        },
                    )
                }
            >
                {hasMenu ? 'Simpan meja & cetak pesanan' : 'Simpan meja'}
            </Button>
        </Modal>
    );
}
