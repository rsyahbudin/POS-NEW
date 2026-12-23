import { Plus, Search, Star, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { ProductArt } from '@/components/pos/product-art';
import { t } from '@/lang';
import { rupiah } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Category, Product } from '@/types/pos';

type CatFilter = number | 'all' | 'favorites';

/**
 * Menu for the cashier and the waiter: photo (or tinted monogram) tiles, a badge with how many of the item are already
 * in the order, a category rail on wide screens and category chips on small ones.
 * Short tap adds; long-press opens the customize sheet when the parent supports it.
 */
export function ProductGrid({
    menu,
    soldOut,
    inCart,
    onPick,
}: {
    menu: Category[];
    soldOut: number[];
    inCart: Record<number, number>;
    onPick: (p: Product, opts?: { customize?: boolean }) => void;
}) {
    const [cat, setCat] = useState<CatFilter>('all');
    const [q, setQ] = useState('');
    const searchRef = useRef<HTMLInputElement>(null);
    const hold = useRef<{
        id: number;
        timer: number | null;
        long: boolean;
        x: number;
        y: number;
    } | null>(null);
    /** Skip the ghost click after a pointerup/long-press so we do not double-add. */
    const skipClick = useRef(false);
    /** Finger moved far enough that this press was a scroll, not a tap. */
    const scrolled = useRef(false);
    const tintOf = useMemo(
        () => new Map(menu.map((c, i) => [c.id, i] as const)),
        [menu],
    );
    const hasFavorites = menu.some((c) =>
        c.products.some((p) => p.is_favorite),
    );
    const searching = q.trim().length > 0;

    const products = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const seen = new Set<number>();

        const list = menu
            .filter(
                (c) =>
                    searching ||
                    cat === 'all' ||
                    cat === 'favorites' ||
                    c.id === cat,
            )
            .flatMap((c) =>
                c.products.map((p) => ({ p, tint: tintOf.get(c.id) ?? 0 })),
            )
            .filter(({ p }) => {
                if (!searching && cat === 'favorites' && !p.is_favorite) {
                    return false;
                }
                if (seen.has(p.id)) {
                    return false;
                }
                seen.add(p.id);

                return words.every((w) =>
                    `${p.name} ${p.sku ?? ''}`.toLowerCase().includes(w),
                );
            });

        // recommended (favorite) menu items first; a mixed list (all, favorites, search) then reads A to Z, one category keeps its menu order
        const fav = (x: { p: { is_favorite?: boolean } }) =>
            x.p.is_favorite ? 0 : 1;

        return searching || cat === 'all' || cat === 'favorites'
            ? [...list].sort(
                  (a, b) =>
                      fav(a) - fav(b) || a.p.name.localeCompare(b.p.name, 'id'),
              )
            : [...list].sort((a, b) => fav(a) - fav(b));
    }, [menu, cat, q, tintOf, searching]);

    const cats: { id: CatFilter; name: string }[] = [
        { id: 'all', name: t('Semua') },
        ...(hasFavorites
            ? [{ id: 'favorites' as const, name: t('Favorit') }]
            : []),
        ...menu,
    ];
    // No photos at all: the monogram tiles only waste space, so show compact text tiles and fit more items per screen.
    const compact = !menu.some((c) => c.products.some((p) => p.image));

    const stopTimer = () => {
        if (hold.current?.timer) {
            window.clearTimeout(hold.current.timer);
            hold.current.timer = null;
        }
    };

    const startHold = (p: Product, x: number, y: number) => {
        stopTimer();
        scrolled.current = false;
        hold.current = {
            id: p.id,
            long: false,
            x,
            y,
            timer: window.setTimeout(() => {
                // Long-press opens customize; ignore if the finger already scrolled away.
                if (hold.current?.id === p.id && !scrolled.current) {
                    hold.current.long = true;
                    hold.current.timer = null;
                    skipClick.current = true;
                    onPick(p, { customize: true });
                }
            }, 420),
        };
    };

    const pick = (p: Product) => {
        onPick(p);
        if (searching) {
            setQ('');
        }
    };

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="sticky top-0 z-10 -mx-0 bg-background/95 pb-1 backdrop-blur-sm">
                    <div className="relative">
                        <Search
                            className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
                            aria-hidden
                        />
                        <input
                            ref={searchRef}
                            type="search"
                            enterKeyHint="search"
                            autoCapitalize="off"
                            autoCorrect="off"
                            className="h-12 w-full rounded-[14px] border bg-card pr-10 pl-10 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:text-sm md:h-11 md:h-[52px] xl:h-[52px]"
                            placeholder={t('Cari nama / kode produk')}
                            aria-label={t('Cari produk')}
                            value={q}
                            onChange={(e) => setQ(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                    setQ('');
                                    e.currentTarget.blur();
                                }
                                if (
                                    e.key === 'Enter' &&
                                    products.length === 1 &&
                                    !soldOut.includes(products[0].p.id) &&
                                    products[0].p.is_available
                                ) {
                                    e.preventDefault();
                                    pick(products[0].p);
                                }
                            }}
                        />
                        {searching && (
                            <button
                                type="button"
                                className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                aria-label={t('Hapus pencarian')}
                                onClick={() => {
                                    setQ('');
                                    searchRef.current?.focus();
                                }}
                            >
                                <X className="size-4" />
                            </button>
                        )}
                    </div>
                    {searching && (
                        <p className="mt-1 text-xs text-muted-foreground">
                            {products.length === 0
                                ? t('Produk tidak ditemukan.')
                                : products.length === 1
                                  ? t('1 hasil · Enter untuk tambah')
                                  : t('{n} hasil · semua kategori', {
                                        n: products.length,
                                    })}
                        </p>
                    )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                    <div
                        role="tablist"
                        aria-label={t('Kategori')}
                        className="flex min-w-0 flex-1 [scrollbar-width:none] gap-2 overflow-x-auto pb-1"
                    >
                        {cats.map((c) => (
                            <button
                                key={c.id}
                                role="tab"
                                aria-selected={!searching && cat === c.id}
                                disabled={searching}
                                onClick={() => setCat(c.id)}
                                className={cn(
                                    'h-10 shrink-0 rounded-full border px-4 text-sm font-medium whitespace-nowrap transition-colors md:h-9 md:px-3.5 xl:h-11 xl:px-[18px]',
                                    !searching && cat === c.id
                                        ? 'border-foreground bg-foreground text-background'
                                        : 'bg-card text-secondary-foreground hover:bg-muted',
                                    searching && 'opacity-50',
                                )}
                            >
                                {c.name}
                            </button>
                        ))}
                    </div>
                </div>

                <div
                    className={`grid min-h-0 flex-1 auto-rows-min gap-3 md:gap-2 xl:gap-3 ${compact ? 'grid-cols-[repeat(auto-fill,minmax(min(100%,9.25rem),1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(min(100%,9.5rem),1fr))]'} overflow-y-auto pb-24 md:pb-2`}
                >
                    {products.map(({ p, tint }) => {
                        const out = !p.is_available || soldOut.includes(p.id);
                        const n = inCart[p.id] ?? 0;

                        return (
                            <button
                                key={p.id}
                                type="button"
                                disabled={out}
                                onClick={() => {
                                    if (skipClick.current) {
                                        skipClick.current = false;

                                        return;
                                    }
                                    // Keyboard / accessibility when there was no pointer sequence.
                                    pick(p);
                                }}
                                onPointerDown={(e) => {
                                    if (out || e.button !== 0) {
                                        return;
                                    }
                                    // Keep receiving release even if the finger slides a little.
                                    e.currentTarget.setPointerCapture(
                                        e.pointerId,
                                    );
                                    startHold(p, e.clientX, e.clientY);
                                }}
                                onPointerUp={() => {
                                    const h = hold.current;
                                    stopTimer();
                                    hold.current = null;
                                    // Short tap → add (or open sheet). Ignore scroll drags and long-press.
                                    if (
                                        !h ||
                                        h.long ||
                                        h.id !== p.id ||
                                        scrolled.current
                                    ) {
                                        scrolled.current = false;

                                        return;
                                    }
                                    skipClick.current = true;
                                    pick(p);
                                }}
                                onPointerCancel={() => {
                                    stopTimer();
                                    if (hold.current?.long) {
                                        skipClick.current = true;
                                    }
                                    hold.current = null;
                                    scrolled.current = false;
                                }}
                                onPointerMove={(e) => {
                                    const h = hold.current;
                                    if (!h) {
                                        return;
                                    }
                                    const dx = Math.abs(e.clientX - h.x);
                                    const dy = Math.abs(e.clientY - h.y);
                                    // Small jitter is still a tap; larger move cancels long-press and add.
                                    if (dx > 28 || dy > 28) {
                                        stopTimer();
                                        scrolled.current = true;
                                    }
                                }}
                                onContextMenu={(e) => {
                                    e.preventDefault();
                                    if (!out) {
                                        stopTimer();
                                        hold.current = null;
                                        scrolled.current = false;
                                        skipClick.current = true;
                                        onPick(p, { customize: true });
                                    }
                                }}
                                className={cn(
                                    'group relative flex touch-manipulation flex-col overflow-hidden rounded-xl border bg-card text-left transition outline-none hover:border-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]',
                                    n > 0 &&
                                        'border-primary shadow-[inset_0_0_0_1px_var(--primary)]',
                                    out &&
                                        'cursor-not-allowed bg-muted text-secondary-foreground',
                                )}
                            >
                                {!compact && (
                                    <div
                                        className={cn(
                                            'aspect-[4/3] w-full overflow-hidden',
                                            out && 'opacity-40 grayscale',
                                        )}
                                    >
                                        <ProductArt
                                            name={p.name}
                                            image={p.image}
                                            tint={tint}
                                        />
                                    </div>
                                )}
                                <div
                                    className={cn(
                                        'grid gap-1 p-3',
                                        compact &&
                                            'min-h-[6rem] content-between p-3.5',
                                        compact && out && 'opacity-40',
                                    )}
                                >
                                    <span
                                        className={cn(
                                            'line-clamp-2 min-h-9 text-sm leading-[1.15rem] font-semibold',
                                            compact && 'pr-6 text-[15px]',
                                        )}
                                    >
                                        {p.is_favorite && (
                                            <Star
                                                className="mr-1 inline size-3.5 -translate-y-px fill-amber-400 text-warning"
                                                aria-hidden
                                            />
                                        )}
                                        {p.name}
                                    </span>
                                    <span className="flex min-w-0 items-end justify-between gap-1">
                                        <span className="min-w-0 text-[15px] font-semibold break-words tabular-nums">
                                            {p.variants.length > 1
                                                ? `${t('dari')} ${rupiah(Math.min(...p.variants.map((v) => v.price)))}`
                                                : rupiah(p.price)}
                                        </span>
                                        {p.stock_qty !== null && !out && (
                                            <span className="text-xs text-muted-foreground">
                                                {t('sisa')} {p.stock_qty}
                                            </span>
                                        )}
                                    </span>
                                </div>
                                {compact && n === 0 && !out && (
                                    <span
                                        aria-hidden
                                        className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-secondary text-muted-foreground"
                                    >
                                        <Plus className="size-3.5" />
                                    </span>
                                )}
                                {n > 0 && (
                                    <span className="absolute right-3 bottom-3 grid h-7 min-w-7 place-items-center rounded-full bg-primary px-2 text-[13px] font-bold text-primary-foreground tabular-nums">
                                        {n}
                                    </span>
                                )}
                                {out && (
                                    <span className="absolute right-3 bottom-3 rounded-md bg-danger-soft px-2 py-0.5 text-[11px] font-bold text-danger">
                                        {t('HABIS')}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                    {products.length === 0 && !searching && (
                        <p className="col-span-full py-10 text-center text-sm text-muted-foreground">
                            {t('Produk tidak ditemukan.')}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}
