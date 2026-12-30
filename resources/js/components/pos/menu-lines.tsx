import type { Dispatch, SetStateAction } from 'react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/format';
import { Picker } from '@/pages/qr/menu';
import type { Line } from '@/pages/qr/menu';
import type { Category, Product } from '@/types/pos';

type MenuRequest = Record<string, unknown> & { qty: number };
export type SavedLine = {
    request: MenuRequest;
    name: string;
    qty: number;
    options: string[];
    note: string | null;
};
export type Item = { key: string; request: MenuRequest; name: string };

export const savedItems = (lines: SavedLine[]): Item[] =>
    lines.map((l, i) => ({
        key: `saved-${i}`,
        request: l.request,
        name: [l.name, ...l.options].join(' · '),
    }));

/** The menu ordered ahead for a booking: what is on the list, and a search to add to it. */
export function MenuLines({
    menu,
    items,
    setItems,
    locked = false,
    error,
}: {
    menu?: Category[];
    items: Item[];
    setItems: Dispatch<SetStateAction<Item[]>>;
    locked?: boolean;
    error?: string;
}) {
    const [query, setQuery] = useState('');
    const [picking, setPicking] = useState<Product | null>(null);
    const needle = query.trim().toLowerCase();
    // a category name finds its whole list, which is how packages are reached
    const found = needle
        ? (menu ?? [])
              .flatMap((c) =>
                  c.products.filter((p) =>
                      `${c.name} ${p.name}`.toLowerCase().includes(needle),
                  ),
              )
              .slice(0, 12)
        : [];

    const add = (line: Line) => {
        setItems((all) => [
            ...all,
            {
                key: line.key,
                request: {
                    product_id: line.product.id,
                    variant_id: line.variantId,
                    modifier_ids: line.modifierIds,
                    parts: line.parts,
                    qty: line.qty,
                    note: line.note || null,
                },
                name: line.label,
            },
        ]);
        setPicking(null);
        setQuery('');
    };

    return (
        <div className="grid content-start gap-3 rounded-2xl border bg-card p-4">
            <p className="font-semibold">Pesanan (boleh kosong)</p>
            {locked && (
                <p className="text-sm text-muted-foreground">
                    Sudah masuk tagihan. Ubah lewat kasir.
                </p>
            )}
            {items.map((i) => (
                <div
                    key={i.key}
                    className="flex items-center justify-between gap-2 text-sm"
                >
                    <span className="flex min-w-0 items-center gap-2">
                        <Input
                            aria-label={`Jumlah ${i.name}`}
                            inputMode="numeric"
                            className="h-11 w-16 text-center"
                            disabled={locked}
                            value={i.request.qty || ''}
                            onChange={(e) => {
                                const qty = Math.min(
                                    999,
                                    Number(e.target.value.replace(/\D/g, '')),
                                );
                                setItems((all) =>
                                    all.map((x) =>
                                        x.key === i.key
                                            ? {
                                                  ...x,
                                                  request: {
                                                      ...x.request,
                                                      qty,
                                                  },
                                              }
                                            : x,
                                    ),
                                );
                            }}
                        />
                        {i.name}
                    </span>
                    {!locked && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11"
                            onClick={() =>
                                setItems((all) =>
                                    all.filter((x) => x.key !== i.key),
                                )
                            }
                        >
                            Hapus
                        </Button>
                    )}
                </div>
            ))}
            {!locked && (
                <>
                    <Input
                        aria-label="Cari menu atau paket"
                        placeholder={
                            menu ? 'Cari menu atau paket' : 'Memuat menu…'
                        }
                        className="h-11"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    {needle && menu && found.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            Menu tidak ditemukan.
                        </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                        {found.map((p) => (
                            <Button
                                key={p.id}
                                type="button"
                                variant="outline"
                                className="h-11"
                                onClick={() => setPicking(p)}
                            >
                                {p.name} · {rupiah(p.price)}
                            </Button>
                        ))}
                    </div>
                </>
            )}
            {error && <p className="text-sm text-destructive">{error}</p>}
            {picking && (
                <Picker
                    product={picking}
                    maxQty={999}
                    onClose={() => setPicking(null)}
                    onAdd={add}
                />
            )}
        </div>
    );
}
