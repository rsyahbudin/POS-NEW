import { Trash2 } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { useState } from 'react';
import { FormCard } from '@/components/pos/form-layout';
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

export const portions = (items: Item[]) =>
    items.length
        ? `${items.reduce((n, i) => n + i.request.qty, 0)} porsi dipesan`
        : 'Tanpa pesanan';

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
        <FormCard title="Pesanan">
            {locked && (
                <p className="text-sm text-muted-foreground">
                    Sudah masuk tagihan. Ubah lewat kasir.
                </p>
            )}
            {!locked && (
                <div className="grid gap-1">
                    <Input
                        aria-label="Cari menu atau paket"
                        placeholder={
                            menu ? 'Cari menu atau paket' : 'Memuat menu…'
                        }
                        className="h-11"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) =>
                            e.key === 'Enter' && e.preventDefault()
                        }
                    />
                    {needle && menu && (
                        <div className="max-h-72 divide-y overflow-y-auto rounded-xl border">
                            {found.length === 0 && (
                                <p className="p-3 text-sm text-muted-foreground">
                                    Menu tidak ditemukan.
                                </p>
                            )}
                            {found.map((p) => (
                                <button
                                    key={p.id}
                                    type="button"
                                    className="flex min-h-11 w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                                    onClick={() => setPicking(p)}
                                >
                                    <span className="min-w-0">{p.name}</span>
                                    <span className="shrink-0 text-muted-foreground tabular-nums">
                                        {rupiah(p.price)}
                                    </span>
                                </button>
                            ))}
                        </div>
                    )}
                </div>
            )}
            {items.length === 0 && (
                <p className="rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                    Belum ada menu. Boleh dikosongkan.
                </p>
            )}
            {items.length > 0 && (
                <ul className="divide-y">
                    {items.map((i) => (
                        <li
                            key={i.key}
                            className="flex items-center gap-3 py-2 text-sm"
                        >
                            <Input
                                aria-label={`Jumlah ${i.name}`}
                                inputMode="numeric"
                                className="h-11 w-16 shrink-0 text-center tabular-nums"
                                disabled={locked}
                                value={i.request.qty || ''}
                                onFocus={(e) => e.target.select()}
                                onKeyDown={(e) =>
                                    e.key === 'Enter' && e.preventDefault()
                                }
                                onChange={(e) => {
                                    const qty = Math.min(
                                        999,
                                        Number(
                                            e.target.value.replace(/\D/g, ''),
                                        ),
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
                            <span className="min-w-0 flex-1 break-words">
                                {i.name}
                            </span>
                            {!locked && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="size-11 shrink-0 text-muted-foreground hover:text-destructive"
                                    aria-label={`Hapus ${i.name}`}
                                    onClick={() =>
                                        setItems((all) =>
                                            all.filter((x) => x.key !== i.key),
                                        )
                                    }
                                >
                                    <Trash2 className="size-4" />
                                </Button>
                            )}
                        </li>
                    ))}
                </ul>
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
        </FormCard>
    );
}
