import { BellRing, Check, Receipt, Table2 } from 'lucide-react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { t } from '@/lang';
import type { ServiceCall } from '@/types/pos';

/**
 * A guest pressed "Panggil waiter": says plainly what the table wants and offers the one next step for it.
 * Asking for the bill goes straight to the pre-bill; anything else is a "Selesaikan" once someone has helped.
 * The modal is driven by the open calls, so it closes by itself when the call is answered on any device.
 */
export function CallModal({
    call,
    more,
    hasOrder,
    billAsked,
    canBill,
    onBill,
    onOpenTable,
    onDone,
    onLater,
}: {
    call: ServiceCall | null;
    /** How many other calls wait behind this one. */
    more: number;
    /** The table has an open order. */
    hasOrder: boolean;
    /** The bill of that order was already asked for. */
    billAsked: boolean;
    canBill: boolean;
    onBill: () => void;
    onOpenTable: () => void;
    onDone: () => void;
    onLater: () => void;
}) {
    if (!call) {
        return null;
    }

    const wantsBill = call.reason === 'bill';
    const ask = wantsBill
        ? t('Minta bill')
        : call.reason === 'other'
          ? t('Butuh sesuatu (lainnya)')
          : t('Butuh bantuan');

    return (
        <Modal
            open
            onClose={onLater}
            title={`${t('Meja')} ${call.table} ${t('memanggil')}`}
            description={ask}
        >
            <div className="grid gap-4">
                <div className="flex items-center gap-3 rounded-xl bg-warning-soft p-4 text-warning">
                    {wantsBill ? (
                        <Receipt className="size-8 shrink-0" aria-hidden />
                    ) : (
                        <BellRing
                            className="size-8 shrink-0 animate-pulse"
                            aria-hidden
                        />
                    )}
                    <div className="grid">
                        <span className="text-lg font-bold">{ask}</span>
                        <span className="text-sm">
                            {call.repeats > 0
                                ? `${t('Sudah menekan')} ${call.repeats + 1}x`
                                : t('Baru saja menekan tombol panggil')}
                        </span>
                    </div>
                </div>

                {wantsBill ? (
                    <p className="text-sm text-muted-foreground">
                        {!hasOrder
                            ? t(
                                  'Meja ini belum punya pesanan terbuka, jadi belum ada yang ditagih. Selesaikan setelah menemui tamu.',
                              )
                            : billAsked
                              ? t(
                                    'Bill meja ini sudah dibuat. Tampilkan lagi untuk dicetak.',
                                )
                              : t(
                                    'Ketuk Buat pre-bill: tagihan meja ini dibuka dan siap dicetak.',
                                )}
                    </p>
                ) : (
                    <p className="text-sm text-muted-foreground">
                        {t(
                            'Datangi meja ini. Ketuk Selesaikan setelah tamu terbantu, panggilan hilang di semua layar.',
                        )}
                    </p>
                )}

                <div className="grid gap-2">
                    {wantsBill && hasOrder && canBill && (
                        <Button
                            type="button"
                            className="h-14 text-base"
                            onClick={onBill}
                        >
                            <Receipt />{' '}
                            {billAsked
                                ? t('Tampilkan pre-bill')
                                : t('Buat pre-bill')}
                        </Button>
                    )}
                    <Button
                        type="button"
                        className="h-14 text-base"
                        variant={wantsBill && hasOrder ? 'outline' : 'default'}
                        onClick={onDone}
                    >
                        <Check /> {t('Selesaikan')}
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                        {hasOrder && (
                            <Button
                                type="button"
                                variant="outline"
                                className="h-12"
                                onClick={onOpenTable}
                            >
                                <Table2 /> {t('Buka meja')}
                            </Button>
                        )}
                        <Button
                            type="button"
                            variant="ghost"
                            className={`h-12 ${hasOrder ? '' : 'col-span-2'}`}
                            onClick={onLater}
                        >
                            {t('Nanti')}
                        </Button>
                    </div>
                    {more > 0 && (
                        <p className="text-center text-xs text-muted-foreground">
                            +{more} {t('panggilan lain menunggu')}
                        </p>
                    )}
                </div>
            </div>
        </Modal>
    );
}
