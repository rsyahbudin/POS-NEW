import { Head, Link, router, usePage } from '@inertiajs/react';
import { FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { ImportDialog } from '@/components/pos/import-dialog';
import { canImport, importPermissions } from '@/lib/can-import';
import { FormFooter } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import { Advice, PriceCard } from '@/components/pos/price-card';
import { bufferedCost, realizedMarginPct } from '@/lib/pricing';
import {
    RecipeLines,
    recipeCost,
    recipePayload,
    type RecipeLine,
    type RecipeVariant,
} from '@/components/pos/recipe-lines';
import { Field, PageHeader, ResponsiveTable, Tabs } from '@/components/pos/ui';
import { SubNav, inventoryOfficeTabs } from '@/components/pos/sub-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/format';

type Ingredient = { id: number; name: string; unit: string; avg_cost: number };
type Product = {
    id: number;
    name: string;
    category: string;
    price: number;
    is_active: boolean;
    cost: number;
    margin: number;
    margin_own: number | null;
    margin_default: number;
    variants: RecipeVariant[];
    lines: { variant_id: number | null; ingredient_id: number; qty: number }[];
};
type Modifier = {
    id: number;
    name: string;
    group: string;
    lines: { ingredient_id: number; qty: number }[];
};

/** What the list shows for a menu item: its own price and cost, or for one with variants the cheapest variant ("dari"). */
const headline = (p: Product) => {
    const v = [...p.variants].sort((a, b) => a.price - b.price)[0];

    return v
        ? { price: v.price, cost: v.cost ?? p.cost, from: true }
        : { price: p.price, cost: p.cost, from: false };
};

export default function RecipesPage({
    enabled,
    targetMargin,
    costBufferPct,
    paymentFeePct,
    canSetPrice,
    ingredients,
    products,
    modifiers,
}: {
    enabled: boolean;
    targetMargin: number;
    costBufferPct: number;
    paymentFeePct: number;
    canSetPrice: boolean;
    ingredients: Ingredient[];
    products: Product[];
    modifiers: Modifier[];
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const perms = importPermissions(
        usePage().props.auth.user as { permissions?: string[] } | null,
    );
    const [tab, setTab] = useState<'menu' | 'modifier'>('menu');
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState<'all' | 'below' | 'none'>('all');
    const [importing, setImporting] = useState(false);
    const [edit, setEdit] = useState<{
        kind: 'product' | 'modifier';
        id: number;
        title: string;
        variants: RecipeVariant[];
        lines: RecipeLine[];
        price: number;
        /** The menu item's own target margin ('' = follow category / shop-wide) and the one it falls back to. */
        margin?: number | '';
        inherited?: number;
    } | null>(null);
    /** Actual margin after HPP real and QRIS — compare to target, not (harga − HPP) / harga. */
    const marginOf = (p: Product) => {
        const h = headline(p);
        if (!(h.price > 0 && p.lines.length > 0)) {
            return null;
        }

        return realizedMarginPct(
            h.price,
            bufferedCost(h.cost, costBufferPct),
            paymentFeePct,
        );
    };
    const belowTarget = products.filter((p) => {
        const m = marginOf(p);
        return m !== null && m < p.margin;
    }).length;
    const noRecipe = products.filter((p) => p.lines.length === 0).length;
    const avgMargin = (() => {
        const vals = products
            .map(marginOf)
            .filter((m): m is number => m !== null);
        if (vals.length === 0) {
            return null;
        }
        return vals.reduce((a, b) => a + b, 0) / vals.length;
    })();
    const shown = products.filter((p) => {
        if (!p.name.toLowerCase().includes(q.toLowerCase())) {
            return false;
        }
        if (filter === 'none') {
            return p.lines.length === 0;
        }
        if (filter === 'below') {
            const m = marginOf(p);
            return m !== null && m < p.margin;
        }
        return true;
    });
    const marginBadge = (p: Product) => {
        if (p.lines.length === 0) {
            return (
                <span className="inline-flex h-6 items-center rounded-md bg-muted px-2 text-xs font-semibold text-secondary-foreground">
                    Belum ada resep
                </span>
            );
        }
        const m = marginOf(p);
        if (m === null) {
            return '-';
        }
        const label = `${m.toFixed(0)}%`;
        if (m < p.margin - 5) {
            return (
                <span className="inline-flex h-6 items-center rounded-md bg-danger-soft px-2 text-xs font-semibold text-danger">
                    {label} · di bawah target
                </span>
            );
        }
        if (m < p.margin) {
            return (
                <span className="inline-flex h-6 items-center rounded-md bg-warning-soft px-2 text-xs font-semibold text-warning">
                    {label} · sedikit di bawah
                </span>
            );
        }
        return (
            <span className="inline-flex h-6 items-center rounded-md bg-success-soft px-2 text-xs font-semibold text-success">
                {label} · sehat
            </span>
        );
    };

    const applyPrice = (
        productId: number,
        price: number,
        variantId: number | null,
    ) =>
        router.post(
            `/admin/recipes/products/${productId}/price`,
            { price, variant_id: variantId },
            {
                preserveScroll: true,
                onSuccess: () =>
                    setEdit((e) => {
                        if (!e) {
                            return e;
                        }
                        if (variantId) {
                            return {
                                ...e,
                                variants: e.variants.map((v) =>
                                    v.id === variantId ? { ...v, price } : v,
                                ),
                            };
                        }

                        return { ...e, price };
                    }),
            },
        );

    const save = (close = true) => {
        if (!edit) {
            return;
        }

        const url =
            edit.kind === 'product'
                ? `/admin/recipes/products/${edit.id}`
                : `/admin/recipes/modifiers/${edit.id}`;
        router.post(
            url,
            {
                lines: recipePayload(edit.lines, edit.kind === 'product'),
            },
            {
                preserveScroll: true,
                onSuccess: () => {
                    if (close) {
                        setEdit(null);
                    }
                },
            },
        );
    };

    return (
        <>
            <Head title="Resep & HPP" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Resep & HPP"
                    subtitle={`Target margin ${targetMargin}% · HPP pakai rata-rata bergerak${costBufferPct > 0 ? ` + buffer ${costBufferPct}%` : ''}`}
                    actions={
                        canImport('recipes', perms) ? (
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setImporting(true)}
                            >
                                <FileSpreadsheet /> Impor Excel
                            </Button>
                        ) : undefined
                    }
                />
                <SubNav tabs={inventoryOfficeTabs} />
                {!enabled && (
                    <p
                        role="status"
                        className="rounded-2xl border bg-muted p-4 text-sm"
                    >
                        Stok bahan belum aktif di penjualan. Isi resep dulu,
                        lalu aktifkan di{' '}
                        <Link
                            href="/admin/settings"
                            className="font-semibold underline"
                        >
                            Pengaturan › Stok & HPP
                        </Link>
                        .
                    </p>
                )}
                {Object.values(errors ?? {})[0] && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}

                <div className="grid grid-cols-2 gap-3 xl:grid-cols-3 max-xl:[&>:last-child:nth-child(odd)]:col-span-2">
                    <div className="min-w-0 rounded-[14px] border bg-card p-4">
                        <p className="text-sm leading-snug text-muted-foreground">
                            Rata-rata margin (setelah QRIS)
                        </p>
                        <p className="font-display text-[26px] font-semibold tabular-nums">
                            {avgMargin === null
                                ? '—'
                                : `${avgMargin.toFixed(1)}%`}
                        </p>
                    </div>
                    <div className="min-w-0 rounded-[14px] border bg-card p-4">
                        <p className="text-sm leading-snug text-muted-foreground">
                            Di bawah target
                        </p>
                        <p
                            className={`font-display text-[26px] font-semibold tabular-nums ${belowTarget > 0 ? 'text-danger' : ''}`}
                        >
                            {belowTarget} menu
                        </p>
                    </div>
                    <div className="min-w-0 rounded-[14px] border bg-card p-4">
                        <p className="text-sm leading-snug text-muted-foreground">
                            Belum punya resep
                        </p>
                        <p
                            className={`font-display text-[26px] font-semibold tabular-nums ${noRecipe > 0 ? 'text-warning' : ''}`}
                        >
                            {noRecipe} menu
                        </p>
                    </div>
                </div>

                <Tabs
                    value={tab}
                    onChange={setTab}
                    tabs={[
                        { id: 'menu', label: 'Menu' },
                        { id: 'modifier', label: 'Bahan tambahan (modifier)' },
                    ]}
                />

                {tab === 'menu' && (
                    <>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input
                                className="h-11 max-w-sm"
                                placeholder="Cari menu…"
                                value={q}
                                onChange={(e) => setQ(e.target.value)}
                            />
                            {(
                                [
                                    ['all', 'Semua'],
                                    ['below', 'Di bawah target'],
                                    ['none', 'Belum ada resep'],
                                ] as const
                            ).map(([id, label]) => (
                                <button
                                    key={id}
                                    type="button"
                                    aria-pressed={filter === id}
                                    onClick={() => setFilter(id)}
                                    className={`h-11 rounded-full border px-[18px] text-sm font-medium ${filter === id ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card hover:bg-muted'}`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <ResponsiveTable
                            toolbar={false}
                            headers={[
                                'Menu',
                                'Kategori',
                                'Harga',
                                'HPP',
                                'Margin stlh QRIS',
                                'Harga disarankan',
                                'Aksi',
                            ]}
                            numeric={[2, 3, 5]}
                            empty="Tidak ada menu."
                            rows={shown.map((p) => {
                                const h = headline(p);

                                return [
                                    <span key={p.id} className="font-medium">
                                        {p.name}
                                    </span>,
                                    p.category,
                                    h.from
                                        ? `dari ${rupiah(h.price)}`
                                        : rupiah(h.price),
                                    p.lines.length === 0 ? (
                                        <span key="n" className="text-warning">
                                            —
                                        </span>
                                    ) : (
                                        rupiah(
                                            bufferedCost(h.cost, costBufferPct),
                                        )
                                    ),
                                    <span key="m">{marginBadge(p)}</span>,
                                    p.lines.length === 0 ? (
                                        '-'
                                    ) : (
                                        <Advice
                                            key="s"
                                            price={h.price}
                                            cost={h.cost}
                                            margin={p.margin}
                                            buffer={costBufferPct}
                                            fee={paymentFeePct}
                                        />
                                    ),
                                    <span key="a" className="flex justify-end">
                                        <Button
                                            size="sm"
                                            variant="outline"
                                            className="h-9"
                                            onClick={() =>
                                                setEdit({
                                                    kind: 'product',
                                                    id: p.id,
                                                    title: p.name,
                                                    variants: p.variants,
                                                    lines: p.lines.map((l) => ({
                                                        ...l,
                                                    })),
                                                    price: p.price,
                                                    margin: p.margin_own ?? '',
                                                    inherited: p.margin_default,
                                                })
                                            }
                                        >
                                            Atur resep
                                        </Button>
                                    </span>,
                                ];
                            })}
                        />
                    </>
                )}

                {tab === 'modifier' && (
                    <ResponsiveTable
                        headers={['Modifier', 'Grup', 'Bahan tambahan', 'Aksi']}
                        numeric={[2]}
                        empty="Belum ada modifier."
                        rows={modifiers.map((m) => [
                            <span key={m.id} className="font-medium">
                                {m.name}
                            </span>,
                            m.group,
                            m.lines.length > 0
                                ? `${m.lines.length} bahan`
                                : '-',
                            <span key="a" className="flex justify-end">
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-9"
                                    onClick={() =>
                                        setEdit({
                                            kind: 'modifier',
                                            id: m.id,
                                            title: `${m.group}: ${m.name}`,
                                            variants: [],
                                            lines: m.lines.map((l) => ({
                                                ...l,
                                            })),
                                            price: 0,
                                        })
                                    }
                                >
                                    Atur bahan
                                </Button>
                            </span>,
                        ])}
                    />
                )}
            </div>

            {importing && (
                <ImportDialog
                    type="recipes"
                    onClose={() => setImporting(false)}
                    onDone={() => router.reload()}
                />
            )}

            {edit && (
                <Modal
                    open
                    onClose={() => setEdit(null)}
                    title={
                        edit.kind === 'product'
                            ? `Resep ${edit.title}`
                            : `Bahan tambahan ${edit.title}`
                    }
                    description={
                        edit.kind === 'product'
                            ? 'Daftar bahan untuk 1 porsi. HPP dan harga disarankan muncul di bawah setelah bahan terisi.'
                            : 'Bahan ekstra yang terpakai tiap kali modifier ini dipilih.'
                    }
                    className="sm:max-w-2xl"
                >
                    <RecipeLines
                        lines={edit.lines}
                        onChange={(lines) => setEdit({ ...edit, lines })}
                        ingredients={ingredients}
                        variants={edit.variants}
                        showVariants={edit.kind === 'product'}
                    />
                    {edit.kind === 'product' && canSetPrice && (
                        <Field
                            label="Target margin (%)"
                            hint={`Mengubah margin langsung mengubah harga jual menu ini menjadi harga hasil hitungan di bawah. Kosongkan untuk memakai margin kategori atau umum (${edit.inherited ?? targetMargin}%).`}
                        >
                            <Input
                                className="h-12 max-w-40"
                                type="number"
                                min={10}
                                max={90}
                                inputMode="numeric"
                                placeholder={`${edit.inherited ?? targetMargin}`}
                                value={edit.margin ?? ''}
                                onChange={(e) =>
                                    setEdit({
                                        ...edit,
                                        margin:
                                            e.target.value === ''
                                                ? ''
                                                : Number(e.target.value),
                                    })
                                }
                                onBlur={() => {
                                    const v =
                                        edit.margin === '' ||
                                        edit.margin === undefined
                                            ? null
                                            : edit.margin;
                                    const own =
                                        products.find((x) => x.id === edit.id)
                                            ?.margin_own ?? null;
                                    if (
                                        v !== own &&
                                        (v === null || (v >= 10 && v <= 90))
                                    ) {
                                        router.post(
                                            `/admin/recipes/products/${edit.id}/margin`,
                                            { target_margin: v },
                                            {
                                                preserveScroll: true,
                                                onSuccess: (page) => {
                                                    const fresh = (
                                                        page.props
                                                            .products as Product[]
                                                    ).find(
                                                        (x) => x.id === edit.id,
                                                    );
                                                    if (fresh) {
                                                        setEdit((e) =>
                                                            e
                                                                ? {
                                                                      ...e,
                                                                      price: fresh.price,
                                                                      variants:
                                                                          fresh.variants,
                                                                  }
                                                                : e,
                                                        );
                                                    }
                                                },
                                            },
                                        );
                                    }
                                }}
                            />
                        </Field>
                    )}
                    {edit.kind === 'product' && (
                        <div className="grid gap-2">
                            {(edit.variants.length === 0
                                ? [
                                      {
                                          key: 0 as number,
                                          name: null as string | null,
                                          price: edit.price,
                                          cost: Math.round(
                                              recipeCost(
                                                  edit.lines,
                                                  ingredients,
                                                  null,
                                              ),
                                          ),
                                      },
                                  ]
                                : edit.variants.map((v) => ({
                                      key: v.id,
                                      name: v.name,
                                      price: v.price,
                                      cost: Math.round(
                                          recipeCost(
                                              edit.lines,
                                              ingredients,
                                              v.id,
                                          ),
                                      ),
                                  }))
                            ).map((r) => (
                                <PriceCard
                                    key={r.key}
                                    title={r.name}
                                    price={r.price}
                                    cost={r.cost}
                                    margin={
                                        edit.margin === '' ||
                                        edit.margin === undefined
                                            ? (edit.inherited ?? targetMargin)
                                            : edit.margin
                                    }
                                    buffer={costBufferPct}
                                    fee={paymentFeePct}
                                    onApply={
                                        canSetPrice
                                            ? (rec) =>
                                                  applyPrice(
                                                      edit.id,
                                                      rec,
                                                      edit.variants.length > 0
                                                          ? r.key
                                                          : null,
                                                  )
                                            : undefined
                                    }
                                />
                            ))}
                        </div>
                    )}
                    <FormFooter>
                        <Button className="h-12" onClick={() => save(true)}>
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
