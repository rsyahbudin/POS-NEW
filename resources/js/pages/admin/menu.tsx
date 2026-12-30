import { Head, router, usePage } from '@inertiajs/react';
import { FileSpreadsheet, Plus, Star, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ImportDialog } from '@/components/pos/import-dialog';
import { canImport, importPermissions } from '@/lib/can-import';
import { MenuSetupWizard } from '@/components/pos/menu-setup-wizard';
import { FormFooter } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import { ProductDetailSheet } from '@/components/pos/product-detail';
import {
    Field,
    MoneyInput,
    PageHeader,
    ResponsiveTable,
    Select,
    Tabs,
    TextArea,
    RowMenu,
} from '@/components/pos/ui';
import { FormSection } from '@/components/pos/form-section';
import { useFeatures } from '@/hooks/use-features';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError } from '@/lib/api';
import { dateId, rupiah } from '@/lib/format';
import { InfoNote } from '@/components/pos/info-tip';
import {
    CategoriesTab,
    ModifiersTab,
    StationsTab,
} from '@/pages/admin/menu-setup';
import { ImagePicker } from '@/components/pos/image-picker';
import type { RecipeIngredient } from '@/components/pos/recipe-lines';

type Variant = { id?: number; name: string; price: number };
type Component = {
    product_id: number | '';
    /** Set: the line is open to a whole category and the guest picks one of its menu items. */
    category_id?: number | null;
    /** Set: the guest picks one of these menu items. */
    choice_ids?: number[] | null;
    variant_id: number | null;
    ask_modifiers: boolean;
    qty: number;
};
type Product = {
    id: number;
    name: string;
    sku: string | null;
    description: string | null;
    category_id: number;
    station_id: number | null;
    printer_ids: number[];
    base_price: number;
    target_margin: number | null;
    is_available: boolean;
    is_active: boolean;
    show_in_qr: boolean;
    tax_exempt: boolean;
    sell_from: string | null;
    sell_until: string | null;
    is_favorite: boolean;
    stock_qty: number | null;
    sort: number;
    image: string | null;
    variants: Variant[];
    modifier_group_ids: number[];
    is_bundle: boolean;
    components: Component[];
    recipe_lines?: {
        variant_id: number | null;
        ingredient_id: number;
        qty: number;
    }[];
};
type Group = {
    id: number;
    name: string;
    min_select: number;
    max_select: number;
    is_required: boolean;
    modifiers: {
        id?: number;
        name: string;
        price_delta: number;
        is_default?: boolean;
    }[];
};
type Props = {
    categories: {
        id: number;
        name: string;
        sort: number;
        station_id: number | null;
        target_margin: number | null;
        show_in_qr: boolean;
        booking_only: boolean;
        tax_exempt: boolean;
        is_active: boolean;
        sell_from: string | null;
        sell_until: string | null;
        printer_ids: number[];
    }[];
    printers: { id: number; name: string }[];
    stations: { id: number; name: string; is_active: boolean }[];
    products: Product[];
    modifierGroups: Group[];
    canBundles: boolean;
    inventoryEnabled?: boolean;
    canRecipe?: boolean;
    canSetPrice?: boolean;
    targetMargin?: number;
    costBufferPct?: number;
    paymentFeePct?: number;
    ingredients?: RecipeIngredient[];
};

type Draft = {
    id?: number;
    name: string;
    sku: string;
    description: string;
    category_id: number | '';
    station_id: number | '';
    printer_ids: number[];
    base_price: number | '';
    target_margin: number | '';
    stock_qty: number | '';
    is_available: boolean;
    is_favorite: boolean;
    show_in_qr: boolean;
    tax_exempt: boolean;
    sell_from: string;
    sell_until: string;
    variants: Variant[];
    modifier_group_ids: number[];
    is_bundle: boolean;
    components: Component[];
    image: File | null;
};

/** The edit form filled with a menu item as it is now. */
function toDraft(p: Product): Draft {
    return {
        id: p.id,
        name: p.name,
        sku: p.sku ?? '',
        description: p.description ?? '',
        category_id: p.category_id,
        station_id: p.station_id ?? '',
        printer_ids: p.printer_ids,
        base_price: p.base_price,
        target_margin: p.target_margin ?? '',
        stock_qty: p.stock_qty ?? '',
        is_available: p.is_available,
        is_favorite: p.is_favorite,
        show_in_qr: p.show_in_qr,
        tax_exempt: p.tax_exempt,
        sell_from: p.sell_from ?? '',
        sell_until: p.sell_until ?? '',
        variants: p.variants,
        modifier_group_ids: p.modifier_group_ids,
        is_bundle: p.is_bundle,
        components: p.components,
        image: null,
    };
}

/** "Mulai 1 Jan 2027", "Sampai 31 Jan 2027" or both, for menu that is not sold all year. */
function saleWindowLabel(from: string | null, until: string | null): string {
    if (from && until) {
        return `Dijual ${dateId(from)} – ${dateId(until)}`;
    }

    return from ? `Mulai ${dateId(from)}` : `Berakhir ${dateId(until)}`;
}

const blank = (cat?: number): Draft => ({
    name: '',
    sku: '',
    description: '',
    category_id: cat ?? '',
    station_id: '',
    printer_ids: [],
    base_price: '',
    target_margin: '',
    stock_qty: '',
    is_available: true,
    is_favorite: false,
    show_in_qr: true,
    tax_exempt: false,
    sell_from: '',
    sell_until: '',
    variants: [],
    modifier_group_ids: [],
    is_bundle: false,
    components: [],
    image: null,
});

export default function MenuPage({
    categories,
    printers,
    stations,
    products,
    modifierGroups,
    canBundles,
    inventoryEnabled = false,
    canRecipe = false,
    canSetPrice = false,
    targetMargin = 65,
    costBufferPct = 10,
    paymentFeePct = 1,
    ingredients = [],
}: Props) {
    const features = useFeatures();
    const [tab, setTab] = useState<
        'products' | 'categories' | 'modifiers' | 'stations'
    >('products');
    const [draft, setDraft] = useState<Draft | null>(null);
    const [detailId, setDetailId] = useState<number | null>(null);
    const [wizard, setWizard] = useState<{
        productId?: number;
        name?: string;
        categoryId?: number;
        step?: 1 | 2 | 3;
        lines?: {
            variant_id: number | null;
            ingredient_id: number;
            qty: number;
        }[];
    } | null>(null);
    const [importing, setImporting] = useState<
        'products' | 'menu-options' | null
    >(null);
    const [group, setGroup] = useState<Group | null>(null);
    const errors = usePage().props.errors as Record<string, string>;
    const perms = importPermissions(
        usePage().props.auth.user as { permissions?: string[] } | null,
    );
    const [local, setLocal] = useState<Record<number, boolean>>({});
    const [show, setShow] = useState<
        'all' | 'active' | 'inactive' | 'favorite'
    >('all');
    const [cat, setCat] = useState<number | 'noprice' | null>(null);
    const useWizard = inventoryEnabled && canRecipe;
    const shown = products.filter(
        (p) =>
            (cat === null ||
                (cat === 'noprice'
                    ? !p.is_active &&
                      p.base_price === 0 &&
                      p.variants.every((v) => v.price === 0)
                    : p.category_id === cat)) &&
            (show === 'all' ||
                (show === 'favorite'
                    ? p.is_favorite
                    : (show === 'active') === p.is_active)),
    );
    const waitingPrice = (p: Product) =>
        !p.is_active &&
        p.base_price === 0 &&
        p.variants.every((v) => v.price === 0);

    const save = () => {
        if (!draft) return;
        const body: Record<
            string,
            | string
            | number
            | boolean
            | File
            | null
            | Variant[]
            | number[]
            | Component[]
        > = {
            name: draft.name,
            description: draft.description || null,
            category_id: draft.category_id,
            station_id: draft.station_id || null,
            base_price: draft.base_price === '' ? 0 : draft.base_price,
            target_margin:
                draft.target_margin === '' ? null : draft.target_margin,
            stock_qty: draft.stock_qty === '' ? null : draft.stock_qty,
            is_available: draft.is_available ? 1 : 0,
            is_favorite: draft.is_favorite ? 1 : 0,
            show_in_qr: draft.show_in_qr ? 1 : 0,
            tax_exempt: draft.tax_exempt ? 1 : 0,
            sell_from: draft.sell_from || null,
            sell_until: draft.sell_until || null,
            variants: draft.variants,
            modifier_group_ids: draft.modifier_group_ids,
            printer_ids: draft.printer_ids,
            is_bundle: draft.is_bundle ? 1 : 0,
            components: draft.is_bundle ? draft.components : [],
        };
        if (draft.image) body.image = draft.image;
        router.post(
            draft.id ? `/admin/products/${draft.id}` : '/admin/products',
            body,
            {
                forceFormData: true,
                preserveScroll: true,
                onSuccess: () => setDraft(null),
            },
        );
    };

    const toggle = async (p: Product) => {
        const next = !(local[p.id] ?? p.is_available);
        setLocal((l) => ({ ...l, [p.id]: next }));
        try {
            await api('POST', `/pos/products/${p.id}/availability`, {
                is_available: next,
            });
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : 'Gagal');
            setLocal((l) => ({ ...l, [p.id]: !next }));
        }
    };

    return (
        <>
            <Head title="Menu" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Menu"
                    actions={
                        tab === 'products' ? (
                            <>
                                {canImport('products', perms) && (
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() => setImporting('products')}
                                    >
                                        <FileSpreadsheet /> Impor Excel
                                    </Button>
                                )}
                                {canImport('menu-options', perms) && (
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() =>
                                            setImporting('menu-options')
                                        }
                                    >
                                        <FileSpreadsheet /> Impor varian & opsi
                                    </Button>
                                )}
                                {useWizard ? (
                                    <>
                                        <Button
                                            variant="outline"
                                            className="h-11"
                                            onClick={() =>
                                                setDraft(
                                                    blank(categories[0]?.id),
                                                )
                                            }
                                        >
                                            <Plus /> Produk lengkap
                                        </Button>
                                        <Button
                                            className="h-11"
                                            onClick={() => setWizard({})}
                                        >
                                            <Plus /> Siapkan menu
                                        </Button>
                                    </>
                                ) : (
                                    <Button
                                        className="h-11"
                                        onClick={() =>
                                            setDraft(blank(categories[0]?.id))
                                        }
                                    >
                                        <Plus /> Produk
                                    </Button>
                                )}
                            </>
                        ) : tab === 'modifiers' ? (
                            <Button
                                className="h-11"
                                onClick={() =>
                                    setGroup({
                                        id: 0,
                                        name: '',
                                        min_select: 0,
                                        max_select: 1,
                                        is_required: false,
                                        modifiers: [
                                            {
                                                name: '',
                                                price_delta: 0,
                                                is_default: false,
                                            },
                                        ],
                                    })
                                }
                            >
                                <Plus /> Grup modifier
                            </Button>
                        ) : undefined
                    }
                />
                <Tabs
                    value={tab}
                    onChange={setTab}
                    tabs={[
                        { id: 'products', label: 'Produk' },
                        { id: 'categories', label: 'Kategori' },
                        { id: 'modifiers', label: 'Modifier' },
                        ...(features.stations
                            ? [{ id: 'stations' as const, label: 'Station' }]
                            : []),
                    ]}
                />
                {Object.values(errors ?? {})[0] && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}

                {tab === 'products' && (
                    <div className="flex flex-wrap items-center gap-2">
                        {[
                            { id: null, label: 'Semua' },
                            ...categories.map((c) => ({
                                id: c.id,
                                label: c.name,
                            })),
                        ].map((c) => (
                            <button
                                key={String(c.id)}
                                type="button"
                                aria-pressed={cat === c.id}
                                onClick={() => setCat(c.id)}
                                className={`h-10 shrink-0 rounded-full border px-4 text-sm font-medium ${cat === c.id ? 'border-primary/40 bg-primary/10 text-primary' : 'bg-card text-foreground/80'}`}
                            >
                                {c.label}
                            </button>
                        ))}
                        {products.some(waitingPrice) && (
                            <button
                                type="button"
                                aria-pressed={cat === 'noprice'}
                                onClick={() =>
                                    setCat(cat === 'noprice' ? null : 'noprice')
                                }
                                className={`h-10 shrink-0 rounded-full border px-4 text-sm font-medium ${cat === 'noprice' ? 'border-warning bg-warning-soft text-warning' : 'border-warning/40 text-warning'}`}
                            >
                                Belum ada harga ·{' '}
                                {products.filter(waitingPrice).length}
                            </button>
                        )}
                        <select
                            value={show}
                            onChange={(e) =>
                                setShow(e.target.value as typeof show)
                            }
                            aria-label="Tampilkan"
                            className="h-11 rounded-[10px] border bg-card px-3 text-sm"
                        >
                            <option value="all">Semua</option>
                            <option value="active">Aktif</option>
                            <option value="inactive">Nonaktif</option>
                            <option value="favorite">Favorit</option>
                        </select>
                    </div>
                )}
                {tab === 'products' && (
                    <ResponsiveTable
                        headers={[
                            'Menu',
                            'SKU',
                            'Harga',
                            'Stok porsi',
                            'Status',
                            'Aksi',
                        ]}
                        numeric={[2, 3]}
                        empty="Belum ada menu."
                        onRowClick={(i) => setDetailId(shown[i].id)}
                        rows={shown.map((p) => {
                            const on = local[p.id] ?? p.is_available;

                            return [
                                <span
                                    key={p.id}
                                    className="flex items-center gap-2"
                                >
                                    {p.image && (
                                        <img
                                            src={p.image}
                                            alt=""
                                            className="size-10 rounded-lg object-cover"
                                        />
                                    )}
                                    <span>
                                        <span className="flex items-center gap-1.5 font-medium">
                                            {p.is_favorite && (
                                                <Star
                                                    className="size-3.5 shrink-0 fill-amber-400 text-warning"
                                                    aria-label="Favorit"
                                                />
                                            )}
                                            {p.name}
                                        </span>
                                        {(p.sell_from || p.sell_until) && (
                                            <span className="block text-xs font-medium text-info">
                                                {saleWindowLabel(
                                                    p.sell_from,
                                                    p.sell_until,
                                                )}
                                            </span>
                                        )}
                                        <span className="block text-xs text-muted-foreground">
                                            {categories.find(
                                                (c) => c.id === p.category_id,
                                            )?.name ?? '-'}
                                            {p.variants.length > 0 &&
                                                ` · ${p.variants.length} varian`}
                                        </span>
                                        {p.is_bundle && (
                                            <span className="block text-xs text-muted-foreground">
                                                Paket · {p.components.length}{' '}
                                                menu
                                            </span>
                                        )}
                                    </span>
                                </span>,
                                p.sku ?? '-',
                                rupiah(p.base_price),
                                p.stock_qty ?? '∞',
                                !p.is_active ? (
                                    <Badge
                                        key="n"
                                        variant={
                                            waitingPrice(p)
                                                ? 'warning'
                                                : 'neutral'
                                        }
                                    >
                                        {waitingPrice(p)
                                            ? 'Belum ada harga'
                                            : 'Nonaktif'}
                                    </Badge>
                                ) : on ? (
                                    <Badge key="s" variant="success">
                                        Tersedia
                                    </Badge>
                                ) : (
                                    <Badge key="h" variant="danger">
                                        Habis
                                    </Badge>
                                ),
                                <span
                                    key="a"
                                    className="flex flex-wrap justify-end gap-1.5"
                                >
                                    {useWizard && waitingPrice(p) && (
                                        <Button
                                            size="sm"
                                            className="h-9"
                                            onClick={() =>
                                                setWizard({
                                                    productId: p.id,
                                                    name: p.name,
                                                    categoryId: p.category_id,
                                                    step:
                                                        (p.recipe_lines
                                                            ?.length ?? 0) > 0
                                                            ? 3
                                                            : 2,
                                                    lines: p.recipe_lines,
                                                })
                                            }
                                        >
                                            Lanjutkan
                                        </Button>
                                    )}
                                    <Button
                                        size="icon"
                                        variant="outline"
                                        className="size-9"
                                        aria-label={
                                            p.is_favorite
                                                ? `Hapus favorit ${p.name}`
                                                : `Jadikan favorit ${p.name}`
                                        }
                                        aria-pressed={p.is_favorite}
                                        onClick={() =>
                                            router.post(
                                                `/admin/products/${p.id}/favorite`,
                                                {
                                                    is_favorite: !p.is_favorite,
                                                },
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <Star
                                            className={
                                                p.is_favorite
                                                    ? 'fill-amber-400 text-warning'
                                                    : ''
                                            }
                                        />
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant={on ? 'outline' : 'destructive'}
                                        className="h-9"
                                        aria-pressed={!on}
                                        disabled={!p.is_active}
                                        onClick={() => toggle(p)}
                                    >
                                        {on ? 'Tandai habis' : 'Tersedia lagi'}
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-9"
                                        onClick={() => setDraft(toDraft(p))}
                                    >
                                        Ubah
                                    </Button>
                                    <RowMenu
                                        label={`Aksi lain untuk ${p.name}`}
                                        items={[
                                            {
                                                label: p.is_active
                                                    ? 'Nonaktifkan'
                                                    : 'Aktifkan menu',
                                                onSelect: () =>
                                                    router.post(
                                                        `/admin/products/${p.id}/active`,
                                                        {
                                                            is_active:
                                                                !p.is_active,
                                                        },
                                                        {
                                                            preserveScroll: true,
                                                        },
                                                    ),
                                            },
                                            {
                                                label: 'Hapus',
                                                destructive: true,
                                                onSelect: () =>
                                                    confirm(
                                                        `Hapus ${p.name}? Order lama tetap aman.`,
                                                    ) &&
                                                    router.delete(
                                                        `/admin/products/${p.id}`,
                                                        {
                                                            preserveScroll: true,
                                                        },
                                                    ),
                                            },
                                        ]}
                                    />
                                </span>,
                            ];
                        })}
                    />
                )}

                {tab === 'categories' && (
                    <CategoriesTab
                        categories={categories}
                        stations={stations}
                        printers={printers}
                        showStations={features.stations}
                        showMargin={inventoryEnabled && canSetPrice}
                        globalMargin={targetMargin}
                    />
                )}
                {tab === 'stations' && features.stations && (
                    <StationsTab stations={stations} categories={categories} />
                )}
                {tab === 'modifiers' && (
                    <ModifiersTab groups={modifierGroups} onEdit={setGroup} />
                )}
            </div>

            {detailId !== null && (
                <ProductDetailSheet
                    productId={detailId}
                    onClose={() => setDetailId(null)}
                    onEdit={(id) => {
                        const p = products.find((x) => x.id === id);
                        setDetailId(null);

                        if (p) {
                            setDraft(toDraft(p));
                        }
                    }}
                />
            )}
            {draft && (
                <Modal
                    open
                    onClose={() => setDraft(null)}
                    title={draft.id ? 'Ubah produk' : 'Produk baru'}
                    className="sm:max-w-xl"
                >
                    <Field label="Nama" error={errors?.name}>
                        <Input
                            className="h-11"
                            value={draft.name}
                            onChange={(e) =>
                                setDraft({ ...draft, name: e.target.value })
                            }
                        />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Kategori">
                            <Select
                                value={draft.category_id}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        category_id: Number(e.target.value),
                                    })
                                }
                            >
                                {categories.map((c) => (
                                    <option key={c.id} value={c.id}>
                                        {c.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field
                            label="Harga dasar"
                            hint="Boleh dikosongkan. Menu baru tanpa harga belum dijual: isi resepnya, lalu pakai harga yang disarankan di Resep & HPP."
                        >
                            <MoneyInput
                                value={draft.base_price}
                                onChange={(v) =>
                                    setDraft({ ...draft, base_price: v })
                                }
                            />
                        </Field>
                    </div>

                    {inventoryEnabled && canSetPrice && (
                        <Field
                            label="Target margin (%)"
                            hint={`Kosongkan untuk memakai margin kategori, atau margin umum ${targetMargin}%. Dipakai Resep & HPP untuk menyarankan harga.`}
                        >
                            <Input
                                className="h-12"
                                type="number"
                                min={10}
                                max={90}
                                inputMode="numeric"
                                placeholder={`${categories.find((c) => c.id === draft.category_id)?.target_margin ?? targetMargin}`}
                                value={draft.target_margin}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        target_margin:
                                            e.target.value === ''
                                                ? ''
                                                : Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                    )}

                    <Field label="Foto menu">
                        <ImagePicker
                            spec="product"
                            file={draft.image}
                            current={
                                products.find((p) => p.id === draft.id)?.image
                            }
                            previewClass="max-w-40"
                            onChange={(image) => setDraft({ ...draft, image })}
                        />
                    </Field>

                    <FormSection
                        title="Pilihan menu"
                        hint="Varian, modifier, dan paket"
                        defaultOpen={
                            draft.variants.length > 0 ||
                            draft.modifier_group_ids.length > 0 ||
                            draft.is_bundle
                        }
                    >
                        {!draft.is_bundle && (
                            <>
                                <fieldset className="grid gap-2">
                                    <legend className="text-sm font-medium">
                                        Varian (mengganti harga dasar)
                                    </legend>
                                    {draft.variants.map((v, i) => (
                                        <div key={i} className="flex gap-2">
                                            <Input
                                                className="h-11"
                                                placeholder="Hot / Iced"
                                                value={v.name}
                                                onChange={(e) =>
                                                    setDraft({
                                                        ...draft,
                                                        variants:
                                                            draft.variants.map(
                                                                (x, j) =>
                                                                    j === i
                                                                        ? {
                                                                              ...x,
                                                                              name: e
                                                                                  .target
                                                                                  .value,
                                                                          }
                                                                        : x,
                                                            ),
                                                    })
                                                }
                                            />
                                            <MoneyInput
                                                value={v.price}
                                                onChange={(n) =>
                                                    setDraft({
                                                        ...draft,
                                                        variants:
                                                            draft.variants.map(
                                                                (x, j) =>
                                                                    j === i
                                                                        ? {
                                                                              ...x,
                                                                              price:
                                                                                  n ===
                                                                                  ''
                                                                                      ? 0
                                                                                      : n,
                                                                          }
                                                                        : x,
                                                            ),
                                                    })
                                                }
                                            />
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                className="size-11"
                                                aria-label="Hapus varian"
                                                onClick={() =>
                                                    setDraft({
                                                        ...draft,
                                                        variants:
                                                            draft.variants.filter(
                                                                (_, j) =>
                                                                    j !== i,
                                                            ),
                                                    })
                                                }
                                            >
                                                <Trash2 />
                                            </Button>
                                        </div>
                                    ))}
                                    <Button
                                        type="button"
                                        variant="outline"
                                        className="h-10"
                                        onClick={() =>
                                            setDraft({
                                                ...draft,
                                                variants: [
                                                    ...draft.variants,
                                                    {
                                                        name: '',
                                                        price:
                                                            draft.base_price ===
                                                            ''
                                                                ? 0
                                                                : draft.base_price,
                                                    },
                                                ],
                                            })
                                        }
                                    >
                                        + Varian
                                    </Button>
                                </fieldset>

                                <fieldset className="grid gap-2 sm:grid-cols-2">
                                    <legend className="mb-2 text-sm font-medium">
                                        Grup modifier
                                    </legend>
                                    {modifierGroups.map((g) => (
                                        <label
                                            key={g.id}
                                            className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm"
                                        >
                                            <input
                                                type="checkbox"
                                                className="size-5"
                                                checked={draft.modifier_group_ids.includes(
                                                    g.id,
                                                )}
                                                onChange={(e) =>
                                                    setDraft({
                                                        ...draft,
                                                        modifier_group_ids: e
                                                            .target.checked
                                                            ? [
                                                                  ...draft.modifier_group_ids,
                                                                  g.id,
                                                              ]
                                                            : draft.modifier_group_ids.filter(
                                                                  (x) =>
                                                                      x !==
                                                                      g.id,
                                                              ),
                                                    })
                                                }
                                            />
                                            {g.name}
                                        </label>
                                    ))}
                                </fieldset>
                            </>
                        )}
                        {(canBundles || draft.is_bundle) && (
                            <fieldset className="grid gap-2 rounded-xl border p-3">
                                <legend className="px-1 text-sm font-medium">
                                    Paket
                                </legend>
                                <label className="flex min-h-11 items-center gap-2 text-sm">
                                    <input
                                        type="checkbox"
                                        className="size-5"
                                        disabled={!canBundles}
                                        checked={draft.is_bundle}
                                        onChange={(e) =>
                                            setDraft({
                                                ...draft,
                                                is_bundle: e.target.checked,
                                            })
                                        }
                                    />
                                    Produk ini paket (isinya beberapa menu)
                                </label>
                                {draft.is_bundle && (
                                    <>
                                        <InfoNote>
                                            Harga paket = harga dasar di atas.
                                            Tiket dipecah per isi: tiap menu
                                            tercetak di printer menu itu sendiri
                                            (Bar, Dapur, dst). Paket sendiri
                                            tidak punya varian atau modifier.
                                            Menu yang punya varian: pilih varian
                                            tetap, atau biarkan &quot;Pelanggan
                                            memilih&quot;. Centang
                                            &quot;Pelanggan memilih opsi&quot;
                                            agar pelanggan menentukan opsi menu
                                            itu (sambal, manis atau tidak); opsi
                                            berbayar menambah harga paket.
                                            "Pilih 1 dari kategori": kasir
                                            memilih satu menu dari kategori itu;
                                            menu baru di kategori otomatis ikut.
                                        </InfoNote>
                                        {draft.components.map((c, i) =>
                                            c.choice_ids ? (
                                                <ChoiceLine
                                                    key={i}
                                                    line={c}
                                                    options={products.filter(
                                                        (p) =>
                                                            !p.is_bundle &&
                                                            p.id !== draft.id,
                                                    )}
                                                    onChange={(next) =>
                                                        setDraft({
                                                            ...draft,
                                                            components: next
                                                                ? draft.components.map(
                                                                      (x, j) =>
                                                                          j ===
                                                                          i
                                                                              ? next
                                                                              : x,
                                                                  )
                                                                : draft.components.filter(
                                                                      (_, j) =>
                                                                          j !==
                                                                          i,
                                                                  ),
                                                        })
                                                    }
                                                />
                                            ) : c.category_id ? (
                                                <div
                                                    key={i}
                                                    className="flex flex-wrap items-center gap-2"
                                                >
                                                    <span className="text-sm font-medium">
                                                        Pilih 1 dari
                                                    </span>
                                                    <Select
                                                        value={c.category_id}
                                                        aria-label="Kategori"
                                                        onChange={(e) =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.map(
                                                                        (
                                                                            x,
                                                                            j,
                                                                        ) =>
                                                                            j ===
                                                                            i
                                                                                ? {
                                                                                      ...x,
                                                                                      category_id:
                                                                                          Number(
                                                                                              e
                                                                                                  .target
                                                                                                  .value,
                                                                                          ),
                                                                                  }
                                                                                : x,
                                                                    ),
                                                            })
                                                        }
                                                    >
                                                        {categories.map(
                                                            (cat) => (
                                                                <option
                                                                    key={cat.id}
                                                                    value={
                                                                        cat.id
                                                                    }
                                                                >
                                                                    {cat.name}
                                                                </option>
                                                            ),
                                                        )}
                                                    </Select>
                                                    <MoneyInput
                                                        value={c.qty}
                                                        onChange={(n) =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.map(
                                                                        (
                                                                            x,
                                                                            j,
                                                                        ) =>
                                                                            j ===
                                                                            i
                                                                                ? {
                                                                                      ...x,
                                                                                      qty:
                                                                                          n ===
                                                                                          ''
                                                                                              ? 1
                                                                                              : n,
                                                                                  }
                                                                                : x,
                                                                    ),
                                                            })
                                                        }
                                                    />
                                                    <label className="flex min-h-11 items-center gap-2 text-xs">
                                                        <input
                                                            type="checkbox"
                                                            className="size-5"
                                                            checked={
                                                                c.ask_modifiers
                                                            }
                                                            onChange={(e) =>
                                                                setDraft({
                                                                    ...draft,
                                                                    components:
                                                                        draft.components.map(
                                                                            (
                                                                                x,
                                                                                j,
                                                                            ) =>
                                                                                j ===
                                                                                i
                                                                                    ? {
                                                                                          ...x,
                                                                                          ask_modifiers:
                                                                                              e
                                                                                                  .target
                                                                                                  .checked,
                                                                                      }
                                                                                    : x,
                                                                        ),
                                                                })
                                                            }
                                                        />
                                                        Pelanggan memilih opsi
                                                    </label>
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-11 shrink-0"
                                                        aria-label="Hapus isi paket"
                                                        onClick={() =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.filter(
                                                                        (
                                                                            _,
                                                                            j,
                                                                        ) =>
                                                                            j !==
                                                                            i,
                                                                    ),
                                                            })
                                                        }
                                                    >
                                                        <Trash2 />
                                                    </Button>
                                                </div>
                                            ) : (
                                                <div
                                                    key={i}
                                                    className="flex flex-wrap items-center gap-2"
                                                >
                                                    <Select
                                                        value={c.product_id}
                                                        onChange={(e) =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.map(
                                                                        (
                                                                            x,
                                                                            j,
                                                                        ) =>
                                                                            j ===
                                                                            i
                                                                                ? {
                                                                                      ...x,
                                                                                      variant_id:
                                                                                          null,
                                                                                      product_id:
                                                                                          e
                                                                                              .target
                                                                                              .value
                                                                                              ? Number(
                                                                                                    e
                                                                                                        .target
                                                                                                        .value,
                                                                                                )
                                                                                              : '',
                                                                                  }
                                                                                : x,
                                                                    ),
                                                            })
                                                        }
                                                    >
                                                        <option value="">
                                                            Pilih menu
                                                        </option>
                                                        {products
                                                            .filter(
                                                                (p) =>
                                                                    !p.is_bundle &&
                                                                    p.id !==
                                                                        draft.id,
                                                            )
                                                            .map((p) => (
                                                                <option
                                                                    key={p.id}
                                                                    value={p.id}
                                                                >
                                                                    {p.name}
                                                                </option>
                                                            ))}
                                                    </Select>
                                                    {(products.find(
                                                        (p) =>
                                                            p.id ===
                                                            c.product_id,
                                                    )?.variants.length ?? 0) >
                                                        0 && (
                                                        <Select
                                                            value={
                                                                c.variant_id ??
                                                                ''
                                                            }
                                                            aria-label="Varian"
                                                            onChange={(e) =>
                                                                setDraft({
                                                                    ...draft,
                                                                    components:
                                                                        draft.components.map(
                                                                            (
                                                                                x,
                                                                                j,
                                                                            ) =>
                                                                                j ===
                                                                                i
                                                                                    ? {
                                                                                          ...x,
                                                                                          variant_id:
                                                                                              e
                                                                                                  .target
                                                                                                  .value
                                                                                                  ? Number(
                                                                                                        e
                                                                                                            .target
                                                                                                            .value,
                                                                                                    )
                                                                                                  : null,
                                                                                      }
                                                                                    : x,
                                                                        ),
                                                                })
                                                            }
                                                        >
                                                            <option value="">
                                                                Pelanggan
                                                                memilih
                                                            </option>
                                                            {products
                                                                .find(
                                                                    (p) =>
                                                                        p.id ===
                                                                        c.product_id,
                                                                )
                                                                ?.variants.map(
                                                                    (v) => (
                                                                        <option
                                                                            key={
                                                                                v.id
                                                                            }
                                                                            value={
                                                                                v.id
                                                                            }
                                                                        >
                                                                            {
                                                                                v.name
                                                                            }
                                                                        </option>
                                                                    ),
                                                                )}
                                                        </Select>
                                                    )}
                                                    <MoneyInput
                                                        value={c.qty}
                                                        onChange={(n) =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.map(
                                                                        (
                                                                            x,
                                                                            j,
                                                                        ) =>
                                                                            j ===
                                                                            i
                                                                                ? {
                                                                                      ...x,
                                                                                      qty:
                                                                                          n ===
                                                                                          ''
                                                                                              ? 1
                                                                                              : n,
                                                                                  }
                                                                                : x,
                                                                    ),
                                                            })
                                                        }
                                                    />
                                                    {(products.find(
                                                        (p) =>
                                                            p.id ===
                                                            c.product_id,
                                                    )?.modifier_group_ids
                                                        .length ?? 0) > 0 && (
                                                        <label className="flex min-h-11 items-center gap-2 text-xs">
                                                            <input
                                                                type="checkbox"
                                                                className="size-5"
                                                                checked={
                                                                    c.ask_modifiers
                                                                }
                                                                onChange={(e) =>
                                                                    setDraft({
                                                                        ...draft,
                                                                        components:
                                                                            draft.components.map(
                                                                                (
                                                                                    x,
                                                                                    j,
                                                                                ) =>
                                                                                    j ===
                                                                                    i
                                                                                        ? {
                                                                                              ...x,
                                                                                              ask_modifiers:
                                                                                                  e
                                                                                                      .target
                                                                                                      .checked,
                                                                                          }
                                                                                        : x,
                                                                            ),
                                                                    })
                                                                }
                                                            />
                                                            Pelanggan memilih
                                                            opsi
                                                        </label>
                                                    )}
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-11 shrink-0"
                                                        aria-label="Hapus isi paket"
                                                        onClick={() =>
                                                            setDraft({
                                                                ...draft,
                                                                components:
                                                                    draft.components.filter(
                                                                        (
                                                                            _,
                                                                            j,
                                                                        ) =>
                                                                            j !==
                                                                            i,
                                                                    ),
                                                            })
                                                        }
                                                    >
                                                        <Trash2 />
                                                    </Button>
                                                </div>
                                            ),
                                        )}
                                        {errors?.components && (
                                            <p className="text-sm text-destructive">
                                                {errors.components}
                                            </p>
                                        )}
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-10"
                                            onClick={() =>
                                                setDraft({
                                                    ...draft,
                                                    components: [
                                                        ...draft.components,
                                                        {
                                                            product_id: '',
                                                            variant_id: null,
                                                            ask_modifiers: false,
                                                            qty: 1,
                                                        },
                                                    ],
                                                })
                                            }
                                        >
                                            + Isi paket
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-10"
                                            onClick={() =>
                                                setDraft({
                                                    ...draft,
                                                    components: [
                                                        ...draft.components,
                                                        {
                                                            product_id: '',
                                                            category_id:
                                                                categories[0]
                                                                    ?.id ??
                                                                null,
                                                            variant_id: null,
                                                            ask_modifiers: false,
                                                            qty: 1,
                                                        },
                                                    ],
                                                })
                                            }
                                        >
                                            + Pilih 1 dari kategori
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-10"
                                            onClick={() =>
                                                setDraft({
                                                    ...draft,
                                                    components: [
                                                        ...draft.components,
                                                        {
                                                            product_id: '',
                                                            choice_ids: [],
                                                            variant_id: null,
                                                            ask_modifiers: true,
                                                            qty: 1,
                                                        },
                                                    ],
                                                })
                                            }
                                        >
                                            + Pilih 1 dari menu tertentu
                                        </Button>
                                    </>
                                )}
                            </fieldset>
                        )}
                    </FormSection>
                    <FormSection
                        title="Pengaturan lanjutan"
                        hint="Deskripsi, kode, stok porsi, dan lainnya"
                        defaultOpen={
                            draft.stock_qty !== '' ||
                            !!draft.description ||
                            !!draft.station_id ||
                            draft.printer_ids.length > 0
                        }
                    >
                        <Field label="Deskripsi">
                            <TextArea
                                value={draft.description}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        description: e.target.value,
                                    })
                                }
                            />
                        </Field>
                        <div className="grid grid-cols-2 gap-3">
                            <Field
                                label="SKU / kode"
                                hint="Dibuat otomatis, tidak bisa diubah"
                            >
                                <Input
                                    className="h-11 bg-muted"
                                    value={draft.sku || 'Otomatis (MN-xxxx)'}
                                    readOnly
                                    disabled
                                />
                            </Field>
                            <Field
                                label="Stok porsi"
                                hint="Kosong = tidak terbatas"
                            >
                                <MoneyInput
                                    value={draft.stock_qty}
                                    onChange={(v) =>
                                        setDraft({ ...draft, stock_qty: v })
                                    }
                                />
                            </Field>
                        </div>
                        {features.stations && (
                            <Field
                                label="Station"
                                hint="Kosong = ikut station kategori (diatur di tab Kategori). Isi hanya bila menu ini tampil di layar dapur atau bar yang berbeda dari kategorinya."
                            >
                                <Select
                                    value={draft.station_id}
                                    onChange={(e) =>
                                        setDraft({
                                            ...draft,
                                            station_id: e.target.value
                                                ? Number(e.target.value)
                                                : '',
                                        })
                                    }
                                >
                                    <option value="">—</option>
                                    {stations.map((s) => (
                                        <option key={s.id} value={s.id}>
                                            {s.name}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        )}
                        {printers.length > 0 && (
                            <Field
                                label="Printer khusus menu ini (opsional)"
                                hint="Biasanya dikosongkan: menu ikut printer kategorinya. Isi hanya bila menu ini harus tercetak di printer lain dari kategorinya, atau di beberapa printer sekaligus."
                            >
                                <div className="flex flex-wrap gap-2">
                                    {printers.map((pr) => (
                                        <label
                                            key={pr.id}
                                            className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm"
                                        >
                                            <input
                                                type="checkbox"
                                                className="size-5"
                                                checked={draft.printer_ids.includes(
                                                    pr.id,
                                                )}
                                                onChange={(e) =>
                                                    setDraft({
                                                        ...draft,
                                                        printer_ids: e.target
                                                            .checked
                                                            ? [
                                                                  ...draft.printer_ids,
                                                                  pr.id,
                                                              ]
                                                            : draft.printer_ids.filter(
                                                                  (x) =>
                                                                      x !==
                                                                      pr.id,
                                                              ),
                                                    })
                                                }
                                            />
                                            {pr.name}
                                        </label>
                                    ))}
                                </div>
                            </Field>
                        )}
                    </FormSection>
                    <FormSection
                        title="Periode jual (opsional)"
                        defaultOpen={!!(draft.sell_from || draft.sell_until)}
                    >
                        <p className="text-xs text-muted-foreground">
                            Untuk menu musiman atau event. Di luar tanggal ini
                            menu hilang dari kasir dan QR otomatis. Kosongkan
                            untuk menjual terus.
                        </p>
                        <div className="grid gap-3 sm:grid-cols-2">
                            <Field label="Dijual dari">
                                <Input
                                    className="h-11"
                                    type="date"
                                    value={draft.sell_from}
                                    onChange={(e) =>
                                        setDraft({
                                            ...draft,
                                            sell_from: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Sampai tanggal">
                                <Input
                                    className="h-11"
                                    type="date"
                                    value={draft.sell_until}
                                    min={draft.sell_from || undefined}
                                    onChange={(e) =>
                                        setDraft({
                                            ...draft,
                                            sell_until: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                    </FormSection>
                    <div className="grid gap-2 sm:grid-cols-2">
                        <label className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm">
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={draft.is_available}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        is_available: e.target.checked,
                                    })
                                }
                            />
                            Tersedia
                        </label>
                        <label className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm">
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={draft.is_favorite}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        is_favorite: e.target.checked,
                                    })
                                }
                            />
                            <Star className="size-4 fill-amber-400 text-warning" />
                            Favorit (tampil di QR)
                        </label>
                        <label className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm sm:col-span-2">
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={draft.show_in_qr}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        show_in_qr: e.target.checked,
                                    })
                                }
                            />
                            <span className="grid">
                                <span>Tampil di QR meja</span>
                                <span className="text-xs text-muted-foreground">
                                    Matikan untuk menu event atau prasmanan yang
                                    hanya dijual lewat kasir.
                                </span>
                            </span>
                        </label>
                        <label className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm sm:col-span-2">
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={draft.tax_exempt}
                                onChange={(e) =>
                                    setDraft({
                                        ...draft,
                                        tax_exempt: e.target.checked,
                                    })
                                }
                            />
                            <span className="grid">
                                <span>Bebas pajak dan service</span>
                                <span className="text-xs text-muted-foreground">
                                    Untuk menu event. Harga menu tidak ditambah
                                    pajak atau service, dan pesanan campuran
                                    hanya dipajaki pada menu lainnya.
                                </span>
                            </span>
                        </label>
                    </div>
                    <FormFooter>
                        <Button className="h-12" onClick={save}>
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {group && (
                <Modal
                    open
                    onClose={() => setGroup(null)}
                    title={
                        group.id ? 'Ubah grup modifier' : 'Grup modifier baru'
                    }
                >
                    <Field label="Nama">
                        <Input
                            className="h-11"
                            value={group.name}
                            onChange={(e) =>
                                setGroup({ ...group, name: e.target.value })
                            }
                        />
                    </Field>
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Min pilihan">
                            <Input
                                className="h-11"
                                type="number"
                                min={0}
                                value={group.min_select}
                                onChange={(e) =>
                                    setGroup({
                                        ...group,
                                        min_select: Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                        <Field label="Maks pilihan">
                            <Input
                                className="h-11"
                                type="number"
                                min={1}
                                value={group.max_select}
                                onChange={(e) =>
                                    setGroup({
                                        ...group,
                                        max_select: Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <label className="flex min-h-11 items-center gap-2 rounded-lg border bg-card px-3 text-sm">
                        <input
                            type="checkbox"
                            className="size-5"
                            checked={group.is_required}
                            onChange={(e) =>
                                setGroup({
                                    ...group,
                                    is_required: e.target.checked,
                                })
                            }
                        />
                        Wajib dipilih
                    </label>
                    <p className="text-xs text-muted-foreground">
                        Centang Bawaan agar opsi itu sudah terpilih saat kasir
                        atau pelanggan menambah menu.
                    </p>
                    {group.modifiers.map((m, i) => (
                        <div
                            key={i}
                            className="flex flex-wrap items-center gap-2"
                        >
                            <Input
                                className="h-11 min-w-0 flex-1"
                                placeholder="Opsi"
                                value={m.name}
                                onChange={(e) =>
                                    setGroup({
                                        ...group,
                                        modifiers: group.modifiers.map(
                                            (x, j) =>
                                                j === i
                                                    ? {
                                                          ...x,
                                                          name: e.target.value,
                                                      }
                                                    : x,
                                        ),
                                    })
                                }
                            />
                            <Input
                                className="h-11 w-28 text-right"
                                type="number"
                                value={m.price_delta}
                                onChange={(e) =>
                                    setGroup({
                                        ...group,
                                        modifiers: group.modifiers.map(
                                            (x, j) =>
                                                j === i
                                                    ? {
                                                          ...x,
                                                          price_delta: Number(
                                                              e.target.value,
                                                          ),
                                                      }
                                                    : x,
                                        ),
                                    })
                                }
                                aria-label="Tambahan harga"
                            />
                            <label className="flex h-11 items-center gap-1.5 rounded-lg border px-2 text-xs whitespace-nowrap">
                                <input
                                    type="checkbox"
                                    className="size-4"
                                    checked={!!m.is_default}
                                    onChange={(e) =>
                                        setGroup({
                                            ...group,
                                            modifiers: group.modifiers.map(
                                                (x, j) =>
                                                    j === i
                                                        ? {
                                                              ...x,
                                                              is_default:
                                                                  e.target
                                                                      .checked,
                                                          }
                                                        : x,
                                            ),
                                        })
                                    }
                                />
                                Bawaan
                            </label>
                            <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-11"
                                aria-label="Hapus opsi"
                                onClick={() =>
                                    setGroup({
                                        ...group,
                                        modifiers: group.modifiers.filter(
                                            (_, j) => j !== i,
                                        ),
                                    })
                                }
                            >
                                <Trash2 />
                            </Button>
                        </div>
                    ))}
                    <Button
                        type="button"
                        variant="outline"
                        className="h-10"
                        onClick={() =>
                            setGroup({
                                ...group,
                                modifiers: [
                                    ...group.modifiers,
                                    {
                                        name: '',
                                        price_delta: 0,
                                        is_default: false,
                                    },
                                ],
                            })
                        }
                    >
                        + Opsi
                    </Button>
                    <FormFooter>
                        <Button
                            className="h-12"
                            onClick={() => {
                                const body = {
                                    name: group.name,
                                    min_select: group.min_select,
                                    max_select: group.max_select,
                                    is_required: group.is_required,
                                    modifiers: group.modifiers.map((m) => ({
                                        name: m.name,
                                        price_delta: m.price_delta,
                                        is_default: !!m.is_default,
                                    })),
                                };
                                const opts = {
                                    preserveScroll: true,
                                    onSuccess: () => setGroup(null),
                                };
                                if (group.id) {
                                    router.put(
                                        `/admin/modifier-groups/${group.id}`,
                                        body,
                                        opts,
                                    );
                                } else {
                                    router.post(
                                        '/admin/modifier-groups',
                                        body,
                                        opts,
                                    );
                                }
                            }}
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
            {importing && (
                <ImportDialog
                    type={importing}
                    onClose={() => setImporting(null)}
                    onDone={() => router.reload()}
                />
            )}
            {wizard !== null && useWizard && (
                <MenuSetupWizard
                    open
                    onClose={() => setWizard(null)}
                    categories={categories}
                    ingredients={ingredients}
                    targetMargin={targetMargin}
                    costBufferPct={costBufferPct}
                    paymentFeePct={paymentFeePct}
                    canSetPrice={canSetPrice}
                    start={wizard}
                />
            )}
        </>
    );
}

/** A bundle line "one of these": tick the menu items the guest may choose between. */
function ChoiceLine({
    line,
    options,
    onChange,
}: {
    line: Component;
    options: Product[];
    onChange: (next: Component | null) => void;
}) {
    const [search, setSearch] = useState('');
    const picked = line.choice_ids ?? [];
    const shown = options.filter((p) =>
        p.name.toLowerCase().includes(search.trim().toLowerCase()),
    );

    return (
        <div className="grid gap-2 rounded-xl border p-3">
            <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 text-sm font-medium">
                    Pilih 1 dari:{' '}
                    {options
                        .filter((p) => picked.includes(p.id))
                        .map((p) => p.name)
                        .join(' / ') || 'belum dipilih (minimal 2)'}
                </span>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-11 shrink-0"
                    aria-label="Hapus isi paket"
                    onClick={() => onChange(null)}
                >
                    <Trash2 />
                </Button>
            </div>
            <Input
                className="h-11"
                aria-label="Cari menu pilihan"
                placeholder="Cari menu"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
            />
            <div className="grid max-h-48 gap-0.5 overflow-y-auto">
                {shown.map((p) => (
                    <label
                        key={p.id}
                        className="flex min-h-11 cursor-pointer items-center gap-2 text-sm"
                    >
                        <input
                            type="checkbox"
                            className="size-5"
                            checked={picked.includes(p.id)}
                            onChange={(e) =>
                                onChange({
                                    ...line,
                                    choice_ids: e.target.checked
                                        ? [...picked, p.id]
                                        : picked.filter((id) => id !== p.id),
                                })
                            }
                        />
                        {p.name}
                    </label>
                ))}
            </div>
            <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm">
                    Jumlah
                    <Input
                        className="h-11 w-20"
                        type="number"
                        min={1}
                        max={50}
                        value={line.qty}
                        onChange={(e) =>
                            onChange({
                                ...line,
                                qty: Math.max(1, Number(e.target.value) || 1),
                            })
                        }
                    />
                </label>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="size-5"
                        checked={line.ask_modifiers}
                        onChange={(e) =>
                            onChange({
                                ...line,
                                ask_modifiers: e.target.checked,
                            })
                        }
                    />
                    Pelanggan memilih opsi
                </label>
            </div>
        </div>
    );
}
