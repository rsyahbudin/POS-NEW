import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { rupiah } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Floor, FloorTable, Order, PosState } from '@/types/pos';

type Tab = 'move' | 'merge';

/**
 * Pindah = satu meja kosong (order pindah).
 * Gabung = multi-select: boleh 2, 3, 4+ meja. Bill terpisah dilipat ke order ini, lalu party digabung.
 */
export function MoveDialog({
    order,
    floor: initialFloor,
    onClose,
    onDone,
}: {
    order: Order;
    floor: Floor;
    onClose: () => void;
    onDone: (o: Order, message: string) => void;
}) {
    const [floor, setFloor] = useState<Floor>(initialFloor);
    const [tab, setTab] = useState<Tab>('merge');
    const [busy, setBusy] = useState(false);
    const [loading, setLoading] = useState(true);
    const [selected, setSelected] = useState<number[]>([]);
    const [moveTarget, setMoveTarget] = useState<FloorTable | null>(null);
    const [confirmMerge, setConfirmMerge] = useState(false);

    useEffect(() => {
        let alive = true;
        void (async () => {
            try {
                const state = await api<PosState>('GET', '/pos/state');
                if (alive) {
                    setFloor(state.floor);
                }
            } catch {
                // pakai floor awal
            } finally {
                if (alive) {
                    setLoading(false);
                }
            }
        })();

        return () => {
            alive = false;
        };
    }, []);

    const tables = useMemo(() => {
        const list: FloorTable[] = [];
        for (const area of floor) {
            for (const tb of area.tables) {
                if (tb.id !== order.table?.id) {
                    list.push(tb);
                }
            }
        }

        return list;
    }, [floor, order.table?.id]);

    const empty = tables.filter((tb) => !tb.order);
    const shown = tab === 'move' ? empty : tables;
    const fromName = order.table?.name ?? t('Meja ini');
    const picked = tables.filter((tb) => selected.includes(tb.id));
    const pickedWithBill = picked.filter((tb) => !!tb.order);
    const pickedNames = picked.map((tb) => tb.name).join(', ');

    const toggle = (id: number) => {
        setSelected((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
        );
        setConfirmMerge(false);
    };

    const confirmMove = async () => {
        if (!moveTarget || busy) {
            return;
        }
        setBusy(true);
        try {
            const res = await api<{ order: Order }>(
                'POST',
                `/pos/orders/${order.id}/move-table`,
                { table_id: moveTarget.id },
            );
            onDone(res.order, `${t('Dipindah ke')} ${moveTarget.name}`);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
            setBusy(false);
        }
    };

    const confirmGroup = async () => {
        if (selected.length < 1 || busy || !order.table?.id) {
            return;
        }
        setBusy(true);
        try {
            let current = order;

            // Lipat bill meja lain ke order ini dulu (boleh lebih dari satu).
            for (const tb of pickedWithBill) {
                if (!tb.order) {
                    continue;
                }
                const res = await api<{ order: Order }>(
                    'POST',
                    `/pos/orders/${tb.order.id}/merge`,
                    { target_order_id: current.id },
                );
                current = res.order;
            }

            const ids = [order.table.id, ...selected];
            const res = await api<{ message: string; floor: Floor }>(
                'POST',
                '/pos/tables/group',
                { table_ids: ids },
            );
            const refreshed = await api<{ order: Order }>(
                'GET',
                `/pos/orders/${current.id}`,
            );
            onDone(refreshed.order, res.message);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
            setBusy(false);
        }
    };

    const confirming =
        (tab === 'merge' && confirmMerge) || (tab === 'move' && moveTarget);

    return (
        <Modal
            open
            onClose={onClose}
            title={t('Pindah / gabung meja')}
            description={`${fromName}${order.number ? ` · ${order.number}` : ''}`}
            className="sm:max-w-2xl"
        >
            {confirming ? (
                <div className="grid gap-4">
                    <div className="rounded-xl border bg-muted/40 p-4 text-sm leading-relaxed">
                        {tab === 'merge' && confirmMerge ? (
                            <>
                                <p className="font-medium">
                                    {t('Gabung meja ini?')}
                                </p>
                                <p className="mt-2 text-muted-foreground">
                                    <span className="font-medium text-foreground">
                                        {fromName}
                                    </span>
                                    {pickedNames ? `, ${pickedNames}` : ''}
                                    .{' '}
                                    {pickedWithBill.length > 0
                                        ? t(
                                              'Bill meja lain dilipat ke bill ini. Semua meja jadi satu party sampai lunas.',
                                          )
                                        : t(
                                              'Jadi satu party. Order / QR dari meja mana saja masuk bill yang sama.',
                                          )}
                                </p>
                            </>
                        ) : moveTarget ? (
                            <>
                                <p className="font-medium">
                                    {t('Pindah ke meja kosong?')}
                                </p>
                                <p className="mt-2 text-muted-foreground">
                                    {t('Order')}{' '}
                                    <span className="font-medium text-foreground">
                                        {fromName}
                                    </span>{' '}
                                    {t('pindah ke')}{' '}
                                    <span className="font-medium text-foreground">
                                        {moveTarget.name}
                                    </span>
                                    . {t('Meja asal jadi kosong.')}
                                </p>
                            </>
                        ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            className="h-12 flex-1"
                            disabled={busy}
                            onClick={() => {
                                setConfirmMerge(false);
                                setMoveTarget(null);
                            }}
                        >
                            {t('Batal')}
                        </Button>
                        <Button
                            type="button"
                            className="h-12 flex-1"
                            disabled={busy}
                            onClick={() =>
                                void (tab === 'merge'
                                    ? confirmGroup()
                                    : confirmMove())
                            }
                        >
                            {tab === 'merge'
                                ? t('Ya, gabung')
                                : t('Ya, pindah')}
                        </Button>
                    </div>
                </div>
            ) : (
                <>
                    <div
                        role="tablist"
                        className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1"
                    >
                        <button
                            type="button"
                            role="tab"
                            aria-selected={tab === 'merge'}
                            className={cn(
                                'h-11 rounded-lg text-sm font-semibold',
                                tab === 'merge'
                                    ? 'bg-card text-foreground shadow-sm'
                                    : 'text-muted-foreground',
                            )}
                            onClick={() => {
                                setTab('merge');
                                setMoveTarget(null);
                            }}
                        >
                            {t('Gabung meja')}
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={tab === 'move'}
                            className={cn(
                                'h-11 rounded-lg text-sm font-semibold',
                                tab === 'move'
                                    ? 'bg-card text-foreground shadow-sm'
                                    : 'text-muted-foreground',
                            )}
                            onClick={() => {
                                setTab('move');
                                setSelected([]);
                                setConfirmMerge(false);
                            }}
                        >
                            {t('Pindah meja')}
                        </button>
                    </div>

                    <p className="text-sm text-muted-foreground">
                        {tab === 'merge'
                            ? t(
                                  'Pilih satu atau lebih meja (boleh 3, 4, …). Kosong = digabung; terisi = bill dilipat ke sini.',
                              )
                            : t(
                                  'Pilih satu meja kosong. Nanti ada konfirmasi sebelum dipindah.',
                              )}
                    </p>

                    {loading ? (
                        <p className="text-sm text-muted-foreground">
                            {t('Memuat denah…')}
                        </p>
                    ) : shown.length === 0 ? (
                        <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                            {tab === 'merge'
                                ? t('Tidak ada meja lain.')
                                : t('Tidak ada meja kosong saat ini.')}
                        </p>
                    ) : (
                        <div className="grid max-h-[50dvh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
                            {shown.map((tb) => {
                                const on =
                                    tab === 'merge' &&
                                    selected.includes(tb.id);

                                return (
                                    <Button
                                        key={tb.id}
                                        type="button"
                                        variant="outline"
                                        disabled={busy}
                                        aria-pressed={on || undefined}
                                        className={cn(
                                            'h-auto min-h-16 min-w-0 flex-col gap-0.5 px-1 whitespace-normal',
                                            on &&
                                                'border-primary/40 bg-primary/5',
                                        )}
                                        onClick={() => {
                                            if (tab === 'merge') {
                                                toggle(tb.id);
                                            } else {
                                                setMoveTarget(tb);
                                            }
                                        }}
                                    >
                                        <span className="font-semibold">
                                            {tb.name}
                                        </span>
                                        <span className="text-[10px] text-muted-foreground">
                                            {tb.order
                                                ? `${tb.order.items} item · ${rupiah(tb.order.grand_total)}`
                                                : t('kosong')}
                                        </span>
                                    </Button>
                                );
                            })}
                        </div>
                    )}

                    {tab === 'merge' && (
                        <Button
                            type="button"
                            className="h-12 w-full"
                            disabled={busy || selected.length < 1}
                            onClick={() => setConfirmMerge(true)}
                        >
                            {selected.length < 1
                                ? t('Pilih meja')
                                : `${t('Gabung')} (${selected.length + 1})`}
                        </Button>
                    )}
                </>
            )}
        </Modal>
    );
}
