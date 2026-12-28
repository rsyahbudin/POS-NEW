import { Head, router, usePage } from '@inertiajs/react';
import { FileSpreadsheet, Plus, Settings2 } from 'lucide-react';
import { useState } from 'react';
import { InfoNote, InfoTip } from '@/components/pos/info-tip';
import { ImportDialog } from '@/components/pos/import-dialog';
import { canImport, importPermissions } from '@/lib/can-import';
import { FormFooter, FormGroup } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    MoneyInput,
    PageHeader,
    ResponsiveTable,
    Select,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { rupiah } from '@/lib/format';
import { cn } from '@/lib/utils';

function DepreciationFormula() {
    return (
        <div className="space-y-2 text-sm leading-relaxed">
            <p className="font-medium">Rumus depresiasi</p>
            <p>
                <span className="font-medium">Nilai buku</span> = nilai
                perolehan − akumulasi depresiasi
            </p>
            <p>
                Nilai perolehan = jumlah unit × harga per unit. Bulan berjalan
                dihitung dari tanggal beli sampai hari ini.
            </p>
            <p className="font-medium">Akumulasi (selama masa manfaat)</p>
            <ul className="list-disc space-y-1.5 pl-4">
                <li>
                    <span className="font-medium">Persen:</span> perolehan × (%
                    ÷ 100) × (bulan berjalan ÷ 12 jika periode tahunan, atau ÷ 1
                    jika bulanan)
                </li>
                <li>
                    <span className="font-medium">Nominal:</span> (Rp per
                    periode ÷ 12 jika tahunan, atau Rp penuh jika bulanan) ×
                    bulan berjalan
                </li>
            </ul>
            <p>
                Contoh persen: aset Rp 12.000.000, 20%/tahun, sudah 12 bulan →
                akumulasi Rp 2.400.000, nilai buku Rp 9.600.000.
            </p>
            <p>
                Setelah masa manfaat habis, akumulasi = nilai perolehan (nilai
                buku Rp 0). Tanpa tanggal beli, belum disusutkan.
            </p>
        </div>
    );
}

type Log = {
    id: number;
    type: string;
    happened_on: string;
    cost: number;
    qty_delta: number | null;
    qty_after: number | null;
    note: string | null;
    user: string | null;
};
type Asset = {
    id: number;
    code: string;
    name: string;
    category: string | null;
    brand: string | null;
    model: string | null;
    serial: string | null;
    quantity: number;
    purchased_on: string | null;
    purchase_price: number;
    location: string | null;
    condition: string;
    notes: string | null;
    useful_life_years: number;
    useful_life_months: number;
    useful_life_label: string;
    acquisition: number;
    accumulated_depreciation: number;
    book_value: number;
    logs: Log[];
};
type Opt = { key: string; label: string };
type LifeUnit = 'month' | 'year';
type RateMode = 'percent' | 'nominal';
type CategoryDefault = {
    name: string;
    life_amount: number;
    life_unit: LifeUnit;
    rate_mode: RateMode;
    rate_amount: number;
    months: number;
    label: string;
    years: number;
};
type DefaultLife = {
    life_amount: number;
    life_unit: LifeUnit;
    rate_mode: RateMode;
    rate_amount: number;
    label: string;
};
type LifeRow = {
    name: string;
    life_amount: number | '';
    life_unit: LifeUnit;
    rate_mode: RateMode;
    rate_amount: number | '';
};
type Props = {
    assets: Asset[];
    summary: {
        items: number;
        value: number;
        book_value: number;
        attention: number;
    };
    conditions: Opt[];
    logTypes: Opt[];
    serviceLogTypes: Opt[];
    qtyOutReasons: Opt[];
    qtyInReasons: Opt[];
    categories: string[];
    categoryDefaults: CategoryDefault[];
    defaultLife: DefaultLife;
    can: { manage: boolean; post_depreciation: boolean };
    journalsEnabled: boolean;
    depreciationRuns: {
        year: number;
        month: number;
        expense_amount: number;
        opening_amount: number;
        asset_count: number;
        posted_at: string | null;
    }[];
};
type Form = {
    id?: number;
    code: string;
    name: string;
    category: string;
    brand: string;
    model: string;
    serial: string;
    quantity: number | '';
    purchased_on: string;
    purchase_price: number | '';
    location: string;
    condition: string;
    notes: string;
};

const blankForm = (category: string): Form => ({
    code: '',
    name: '',
    category,
    brand: '',
    model: '',
    serial: '',
    quantity: 1,
    purchased_on: '',
    purchase_price: '',
    location: '',
    condition: 'good',
    notes: '',
});

export default function AssetsPage({
    assets,
    summary,
    conditions,
    logTypes,
    serviceLogTypes,
    qtyOutReasons,
    qtyInReasons,
    categories,
    categoryDefaults,
    defaultLife,
    can,
    journalsEnabled,
    depreciationRuns,
}: Props) {
    const lifeFor = (category: string) => {
        const hit = categoryDefaults.find(
            (c) => c.name.toLowerCase() === category.trim().toLowerCase(),
        );
        return hit ?? defaultLife;
    };
    const errors = usePage().props.errors as Record<string, string>;
    const perms = importPermissions(
        usePage().props.auth.user as { permissions?: string[] } | null,
    );
    const [q, setQ] = useState('');
    const [cat, setCat] = useState('');
    const [cond, setCond] = useState('');
    const [detail, setDetail] = useState<number | null>(null);
    const [importing, setImporting] = useState(false);
    const [livesOpen, setLivesOpen] = useState(false);
    const [defaultLifeAmount, setDefaultLifeAmount] = useState<number | ''>(
        defaultLife.life_amount,
    );
    const [defaultLifeUnit, setDefaultLifeUnit] = useState<LifeUnit>(
        defaultLife.life_unit,
    );
    const [defaultRateMode, setDefaultRateMode] = useState<RateMode>(
        defaultLife.rate_mode,
    );
    const [defaultRateAmount, setDefaultRateAmount] = useState<number | ''>(
        defaultLife.rate_amount,
    );
    const [lifeRows, setLifeRows] = useState<LifeRow[]>(
        categoryDefaults.map((c) => ({
            name: c.name,
            life_amount: c.life_amount,
            life_unit: c.life_unit,
            rate_mode: c.rate_mode,
            rate_amount: c.rate_amount,
        })),
    );
    const [form, setForm] = useState<Form | null>(null);
    const [newCategory, setNewCategory] = useState(false);
    const [postOpen, setPostOpen] = useState(false);
    const [posting, setPosting] = useState(false);
    const openLives = () => {
        setDefaultLifeAmount(defaultLife.life_amount);
        setDefaultLifeUnit(defaultLife.life_unit);
        setDefaultRateMode(defaultLife.rate_mode);
        setDefaultRateAmount(defaultLife.rate_amount);
        setLifeRows(
            categoryDefaults.map((c) => ({
                name: c.name,
                life_amount: c.life_amount,
                life_unit: c.life_unit,
                rate_mode: c.rate_mode,
                rate_amount: c.rate_amount,
            })),
        );
        setLivesOpen(true);
    };
    const toLifeRow = (): LifeRow => ({
        name: '',
        life_amount: defaultLife.life_amount,
        life_unit: defaultLife.life_unit,
        rate_mode: defaultLife.rate_mode,
        rate_amount: defaultLife.rate_amount,
    });
    const [log, setLog] = useState<{
        asset: Asset;
        type: string;
        happened_on: string;
        cost: number | '';
        note: string;
        condition: string;
        location: string;
    } | null>(null);
    const [qtyChange, setQtyChange] = useState<{
        asset: Asset;
        direction: 'in' | 'out';
        reason: string;
        qty: number | '';
        happened_on: string;
        note: string;
    } | null>(null);
    const label = (opts: Opt[], key: string) =>
        opts.find((o) => o.key === key)?.label ?? key;
    const shown = assets.filter(
        (a) =>
            `${a.name} ${a.code} ${a.brand ?? ''} ${a.model ?? ''} ${a.location ?? ''}`
                .toLowerCase()
                .includes(q.toLowerCase()) &&
            (!cat || a.category === cat) &&
            (!cond || a.condition === cond),
    );
    const opts = { preserveScroll: true };

    return (
        <>
            <Head title="Aset & Alat" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Aset & alat"
                    subtitle="Daftar peralatan outlet, kondisi, dan depresiasi garis lurus per kategori."
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <a href="/assets/export?format=xlsx">
                                    Unduh Excel
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a href="/assets/export?format=pdf">
                                    Unduh PDF
                                </a>
                            </Button>
                            {can.manage && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={openLives}
                                >
                                    <Settings2 /> Atur depresiasi
                                </Button>
                            )}
                            {can.post_depreciation && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setPostOpen(true)}
                                >
                                    Posting ke jurnal
                                </Button>
                            )}
                            {can.manage && canImport('assets', perms) && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setImporting(true)}
                                >
                                    <FileSpreadsheet /> Impor Excel
                                </Button>
                            )}
                            {can.manage && (
                                <Button
                                    className="h-11"
                                    onClick={() => {
                                        setNewCategory(false);
                                        setForm(
                                            blankForm(
                                                categoryDefaults[0]?.name ?? '',
                                            ),
                                        );
                                    }}
                                >
                                    <Plus /> Aset
                                </Button>
                            )}
                        </>
                    }
                />
                {Object.values(errors ?? {})[0] && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}
                <div className="flex flex-wrap gap-2">
                    <InfoNote label="Rumus depresiasi">
                        <DepreciationFormula />
                    </InfoNote>
                    {journalsEnabled ? (
                        <InfoNote label="Jurnal akuntansi">
                            <p>
                                Penyusutan dicatat ke akun Beban Penyusutan
                                (laba rugi) dan Akumulasi Penyusutan + Aset
                                Tetap (neraca). Otomatis tiap tanggal 1 untuk
                                bulan lalu, atau pakai tombol Posting ke jurnal.
                            </p>
                            {depreciationRuns.length > 0 && (
                                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                                    {depreciationRuns.slice(0, 3).map((r) => (
                                        <li key={`${r.year}-${r.month}`}>
                                            {r.month}/{r.year}: beban{' '}
                                            {rupiah(r.expense_amount)}
                                            {r.opening_amount > 0
                                                ? ` · saldo awal ${rupiah(r.opening_amount)}`
                                                : ''}{' '}
                                            · {r.asset_count} aset
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </InfoNote>
                    ) : (
                        <InfoNote label="Jurnal akuntansi">
                            Posting penyusutan dimatikan di Pengaturan (Catat
                            depresiasi aset ke jurnal). Register aset tetap
                            dihitung, tapi belum masuk laba rugi / neraca.
                        </InfoNote>
                    )}
                </div>
                <StatGrid>
                    <Stat
                        label="Jumlah unit"
                        value={summary.items}
                        hint="Tidak termasuk yang tidak dipakai"
                    />
                    <Stat
                        label="Nilai perolehan"
                        value={rupiah(summary.value)}
                    />
                    <Stat
                        label="Nilai buku"
                        value={
                            <span className="inline-flex max-w-full min-w-0 flex-wrap items-center gap-1.5">
                                {rupiah(summary.book_value)}
                                <InfoTip
                                    label="Rumus depresiasi"
                                    className="text-muted-foreground"
                                >
                                    <DepreciationFormula />
                                </InfoTip>
                            </span>
                        }
                        hint="Setelah depresiasi per kategori"
                    />
                    <Stat
                        label="Perlu perhatian"
                        value={summary.attention}
                        hint="Perlu servis atau rusak"
                    />
                </StatGrid>

                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        className="h-11 max-w-sm min-w-48 flex-1"
                        placeholder="Cari nama, kode, lokasi…"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                    />
                    {['', ...categories].map((c) => (
                        <button
                            key={c || 'all'}
                            type="button"
                            aria-pressed={cat === c}
                            onClick={() => setCat(c)}
                            className={cn(
                                'h-10 shrink-0 rounded-full border px-4 text-sm font-medium',
                                cat === c
                                    ? 'border-primary/40 bg-primary/10 text-primary'
                                    : 'bg-card text-foreground/80',
                            )}
                        >
                            {c || 'Semua'}
                        </button>
                    ))}
                    <button
                        type="button"
                        aria-pressed={cond === 'needs_service'}
                        onClick={() =>
                            setCond(
                                cond === 'needs_service' ? '' : 'needs_service',
                            )
                        }
                        className={cn(
                            'h-10 shrink-0 rounded-full border px-4 text-sm font-medium',
                            cond === 'needs_service'
                                ? 'border-warning bg-warning-soft text-warning'
                                : 'border-warning/40 text-warning',
                        )}
                    >
                        Perlu servis ·{' '}
                        {
                            assets.filter(
                                (a) => a.condition === 'needs_service',
                            ).length
                        }
                    </button>
                </div>

                <ResponsiveTable
                    toolbar={false}
                    headers={[
                        'Aset',
                        'Kategori',
                        'Lokasi',
                        'Jumlah',
                        'Nilai perolehan',
                        'Nilai buku',
                        'Kondisi',
                        'Aksi',
                    ]}
                    numeric={[3, 4, 5]}
                    empty={
                        assets.length === 0
                            ? 'Belum ada aset.'
                            : 'Tidak ada aset yang cocok.'
                    }
                    rows={shown.map((a) => [
                        <span key={a.id}>
                            <span className="font-medium">{a.name}</span>
                            <span className="ml-1.5 text-xs text-muted-foreground">
                                {a.code}
                            </span>
                        </span>,
                        <span key="cat">
                            {a.category ?? '-'}
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                                {a.useful_life_label}
                            </span>
                        </span>,
                        a.location ?? '-',
                        a.quantity,
                        a.acquisition > 0 ? rupiah(a.acquisition) : '-',
                        a.acquisition > 0 ? rupiah(a.book_value) : '-',
                        <Badge
                            key="c"
                            variant={
                                a.condition === 'good'
                                    ? 'success'
                                    : a.condition === 'needs_service'
                                      ? 'warning'
                                      : a.condition === 'broken'
                                        ? 'danger'
                                        : 'neutral'
                            }
                        >
                            {label(conditions, a.condition)}
                        </Badge>,
                        <span key="d" className="flex justify-end">
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-9"
                                onClick={() => setDetail(a.id)}
                            >
                                Detail
                            </Button>
                        </span>,
                    ])}
                />
            </div>

            {detail !== null &&
                assets.find((x) => x.id === detail) &&
                (() => {
                    const a = assets.find((x) => x.id === detail) as Asset;

                    return (
                        <Modal
                            open
                            onClose={() => setDetail(null)}
                            title={a.name}
                            description={`${a.code} · ${label(conditions, a.condition)}`}
                            className="sm:max-w-xl"
                        >
                            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Kategori:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.category ?? '-'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Lokasi:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.location ?? '-'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Jumlah:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.quantity} unit
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Merek / model:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {[a.brand, a.model]
                                            .filter(Boolean)
                                            .join(' ') || '-'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        No. seri:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.serial ?? '-'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Tanggal beli:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.purchased_on ?? '-'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Masa manfaat:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {a.useful_life_label}
                                        {a.category
                                            ? ` · ${a.category}`
                                            : ' · default'}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Nilai perolehan:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {rupiah(a.acquisition)} ({a.quantity}{' '}
                                        unit)
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Akum. depresiasi:{' '}
                                    </dt>
                                    <dd className="inline">
                                        {rupiah(a.accumulated_depreciation)}
                                    </dd>
                                </div>
                                <div>
                                    <dt className="inline text-muted-foreground">
                                        Nilai buku:{' '}
                                    </dt>
                                    <dd className="inline-flex items-center gap-1 font-medium">
                                        {rupiah(a.book_value)}
                                        <InfoTip label="Rumus depresiasi">
                                            <DepreciationFormula />
                                        </InfoTip>
                                    </dd>
                                </div>
                                {a.notes && (
                                    <div className="sm:col-span-2">
                                        <dt className="inline text-muted-foreground">
                                            Catatan:{' '}
                                        </dt>
                                        <dd className="inline">{a.notes}</dd>
                                    </div>
                                )}
                            </dl>
                            {can.manage && (
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        variant="outline"
                                        className="h-10"
                                        onClick={() => {
                                            setDetail(null);
                                            setLog({
                                                asset: a,
                                                type: 'service',
                                                happened_on: new Date()
                                                    .toISOString()
                                                    .slice(0, 10),
                                                cost: '',
                                                note: '',
                                                condition: '',
                                                location: '',
                                            });
                                        }}
                                    >
                                        Catat servis / riwayat
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="h-10"
                                        onClick={() => {
                                            setDetail(null);
                                            setQtyChange({
                                                asset: a,
                                                direction: 'out',
                                                reason: 'broken',
                                                qty: 1,
                                                happened_on: new Date()
                                                    .toISOString()
                                                    .slice(0, 10),
                                                note: '',
                                            });
                                        }}
                                    >
                                        Ubah jumlah
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="h-10"
                                        onClick={() => {
                                            setDetail(null);
                                            setNewCategory(false);
                                            setForm({
                                                id: a.id,
                                                code: a.code,
                                                name: a.name,
                                                category: a.category ?? '',
                                                brand: a.brand ?? '',
                                                model: a.model ?? '',
                                                serial: a.serial ?? '',
                                                quantity: a.quantity,
                                                purchased_on:
                                                    a.purchased_on ?? '',
                                                purchase_price:
                                                    a.purchase_price,
                                                location: a.location ?? '',
                                                condition: a.condition,
                                                notes: a.notes ?? '',
                                            });
                                        }}
                                    >
                                        Ubah
                                    </Button>
                                    <Button
                                        variant="ghost"
                                        className="h-10 text-destructive"
                                        onClick={() =>
                                            confirm(`Hapus ${a.name}?`) &&
                                            router.delete(`/assets/${a.id}`, {
                                                ...opts,
                                                onSuccess: () =>
                                                    setDetail(null),
                                            })
                                        }
                                    >
                                        Hapus
                                    </Button>
                                </div>
                            )}
                            <div>
                                <p className="mb-1 text-sm font-medium">
                                    Riwayat
                                </p>
                                <ResponsiveTable
                                    headers={[
                                        'Tanggal',
                                        'Jenis',
                                        'Catatan',
                                        'Biaya',
                                        'Oleh',
                                    ]}
                                    numeric={[3]}
                                    empty="Belum ada riwayat."
                                    rows={a.logs.map((l) => [
                                        l.happened_on,
                                        label(logTypes, l.type),
                                        l.note ?? '-',
                                        l.cost > 0 ? rupiah(l.cost) : '-',
                                        l.user ?? '-',
                                    ])}
                                />
                            </div>
                        </Modal>
                    );
                })()}

            {importing && (
                <ImportDialog
                    type="assets"
                    onClose={() => setImporting(false)}
                    onDone={() => router.reload()}
                />
            )}

            {postOpen && (
                <Modal
                    open
                    onClose={() => !posting && setPostOpen(false)}
                    title="Posting ke jurnal"
                    description="Catat penyusutan aset ke pembukuan: laba rugi dan neraca."
                >
                    {(() => {
                        const now = new Date();
                        const year = now.getFullYear();
                        const month = now.getMonth() + 1;
                        const monthNames = [
                            'Januari',
                            'Februari',
                            'Maret',
                            'April',
                            'Mei',
                            'Juni',
                            'Juli',
                            'Agustus',
                            'September',
                            'Oktober',
                            'November',
                            'Desember',
                        ];
                        const period = `${monthNames[month - 1]} ${year}`;
                        const last = depreciationRuns[0];
                        return (
                            <>
                                <div className="space-y-3 text-sm leading-relaxed text-muted-foreground">
                                    <p>
                                        Daftar aset sudah menghitung nilai
                                        perolehan, penyusutan, dan nilai buku.
                                        Posting ini memasukkan angka itu ke
                                        jurnal, jadi baru kelihatan di laporan
                                        akuntansi.
                                    </p>
                                    <p>
                                        Periode sampai{' '}
                                        <span className="font-medium text-foreground">
                                            {period}
                                        </span>
                                        . Bulan sebelumnya yang belum tercatat
                                        ikut disamakan.
                                    </p>
                                    <ul className="list-disc space-y-1.5 pl-4">
                                        <li>
                                            Aset yang belum masuk buku dicatat
                                            sebagai aset tetap.
                                        </li>
                                        <li>
                                            Beban penyusutan masuk ke laba rugi.
                                        </li>
                                        <li>
                                            Akumulasi penyusutan dan nilai aset
                                            tetap masuk ke neraca.
                                        </li>
                                    </ul>
                                    {journalsEnabled ? (
                                        <p>
                                            Biasanya cukup otomatis: tiap
                                            tanggal 1 sistem memposting
                                            penyusutan bulan sebelumnya. Tombol
                                            ini untuk memposting sekarang.
                                        </p>
                                    ) : (
                                        <p>
                                            Pencatatan otomatis sedang dimatikan
                                            di Pengaturan. Daftar aset tetap
                                            dihitung, dan konfirmasi ini
                                            memposting jurnal sekarang.
                                        </p>
                                    )}
                                    {last && (
                                        <p>
                                            Terakhir diposting: {last.month}/
                                            {last.year}, beban{' '}
                                            {rupiah(last.expense_amount)}
                                            {last.opening_amount > 0
                                                ? ` · saldo awal ${rupiah(last.opening_amount)}`
                                                : ''}
                                            .
                                        </p>
                                    )}
                                </div>
                                <div className="grid grid-cols-2 gap-2">
                                    <Button
                                        variant="outline"
                                        className="h-12"
                                        disabled={posting}
                                        onClick={() => setPostOpen(false)}
                                    >
                                        Batal
                                    </Button>
                                    <Button
                                        className="h-12"
                                        disabled={posting}
                                        onClick={() => {
                                            setPosting(true);
                                            router.post(
                                                '/assets/depreciation',
                                                {
                                                    year,
                                                    month,
                                                    catch_up: true,
                                                },
                                                {
                                                    preserveScroll: true,
                                                    onFinish: () =>
                                                        setPosting(false),
                                                    onSuccess: () =>
                                                        setPostOpen(false),
                                                },
                                            );
                                        }}
                                    >
                                        {posting
                                            ? 'Memposting…'
                                            : 'Posting sekarang'}
                                    </Button>
                                </div>
                            </>
                        );
                    })()}
                </Modal>
            )}

            {livesOpen && (
                <Modal
                    open
                    onClose={() => setLivesOpen(false)}
                    title="Atur depresiasi kategori"
                    className="sm:max-w-3xl"
                >
                    <div className="flex items-start gap-2 text-sm text-muted-foreground">
                        <p className="flex-1">
                            Isi masa manfaat, lalu persen atau nominal
                            depresiasi per periode yang sama (tahun/bulan).
                        </p>
                        <InfoTip label="Rumus depresiasi">
                            <DepreciationFormula />
                        </InfoTip>
                    </div>
                    <Field
                        label="Default (kategori baru)"
                        hint="Contoh: 5 tahun + 20%/tahun, atau 5 tahun + Rp 1.000.000/tahun."
                    >
                        <div className="grid gap-2 sm:grid-cols-[5.5rem_7rem_8rem_1fr]">
                            <Input
                                className="h-11"
                                type="number"
                                min={1}
                                max={600}
                                value={defaultLifeAmount}
                                title="Masa manfaat"
                                onChange={(e) =>
                                    setDefaultLifeAmount(
                                        e.target.value === ''
                                            ? ''
                                            : Number(e.target.value),
                                    )
                                }
                            />
                            <Select
                                className="h-11"
                                value={defaultLifeUnit}
                                onChange={(e) =>
                                    setDefaultLifeUnit(
                                        e.target.value as LifeUnit,
                                    )
                                }
                            >
                                <option value="year">tahun</option>
                                <option value="month">bulan</option>
                            </Select>
                            <Select
                                className="h-11"
                                value={defaultRateMode}
                                onChange={(e) =>
                                    setDefaultRateMode(
                                        e.target.value as RateMode,
                                    )
                                }
                            >
                                <option value="percent">Persen</option>
                                <option value="nominal">Nominal</option>
                            </Select>
                            <Input
                                className="h-11"
                                type="number"
                                min={1}
                                max={
                                    defaultRateMode === 'percent'
                                        ? 100
                                        : undefined
                                }
                                value={defaultRateAmount}
                                placeholder={
                                    defaultRateMode === 'percent'
                                        ? `% / ${defaultLifeUnit === 'month' ? 'bulan' : 'tahun'}`
                                        : `Rp / ${defaultLifeUnit === 'month' ? 'bulan' : 'tahun'}`
                                }
                                onChange={(e) =>
                                    setDefaultRateAmount(
                                        e.target.value === ''
                                            ? ''
                                            : Number(e.target.value),
                                    )
                                }
                            />
                        </div>
                    </Field>
                    <div className="grid gap-2">
                        <p className="text-sm font-medium">Per kategori</p>
                        <p className="text-xs text-muted-foreground">
                            Masa manfaat · lalu isi sendiri persen atau nominal.
                        </p>
                        {lifeRows.map((row, i) => (
                            <div
                                key={i}
                                className="grid grid-cols-1 gap-2 rounded-xl border p-2 sm:grid-cols-[1fr_5rem_6.5rem_7.5rem_1fr_auto] sm:items-center"
                            >
                                <Input
                                    className="h-11"
                                    placeholder="Nama kategori"
                                    value={row.name}
                                    onChange={(e) => {
                                        const next = [...lifeRows];
                                        next[i] = {
                                            ...row,
                                            name: e.target.value,
                                        };
                                        setLifeRows(next);
                                    }}
                                />
                                <Input
                                    className="h-11"
                                    type="number"
                                    min={1}
                                    max={600}
                                    value={row.life_amount}
                                    title="Masa manfaat"
                                    onChange={(e) => {
                                        const next = [...lifeRows];
                                        next[i] = {
                                            ...row,
                                            life_amount:
                                                e.target.value === ''
                                                    ? ''
                                                    : Number(e.target.value),
                                        };
                                        setLifeRows(next);
                                    }}
                                />
                                <Select
                                    className="h-11"
                                    value={row.life_unit}
                                    onChange={(e) => {
                                        const next = [...lifeRows];
                                        next[i] = {
                                            ...row,
                                            life_unit: e.target
                                                .value as LifeUnit,
                                        };
                                        setLifeRows(next);
                                    }}
                                >
                                    <option value="year">tahun</option>
                                    <option value="month">bulan</option>
                                </Select>
                                <Select
                                    className="h-11"
                                    value={row.rate_mode}
                                    onChange={(e) => {
                                        const next = [...lifeRows];
                                        next[i] = {
                                            ...row,
                                            rate_mode: e.target
                                                .value as RateMode,
                                        };
                                        setLifeRows(next);
                                    }}
                                >
                                    <option value="percent">Persen</option>
                                    <option value="nominal">Nominal</option>
                                </Select>
                                <Input
                                    className="h-11"
                                    type="number"
                                    min={1}
                                    max={
                                        row.rate_mode === 'percent'
                                            ? 100
                                            : undefined
                                    }
                                    value={row.rate_amount}
                                    placeholder={
                                        row.rate_mode === 'percent' ? '%' : 'Rp'
                                    }
                                    onChange={(e) => {
                                        const next = [...lifeRows];
                                        next[i] = {
                                            ...row,
                                            rate_amount:
                                                e.target.value === ''
                                                    ? ''
                                                    : Number(e.target.value),
                                        };
                                        setLifeRows(next);
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="ghost"
                                    className="h-11 px-2 text-destructive"
                                    disabled={lifeRows.length <= 1}
                                    onClick={() =>
                                        setLifeRows(
                                            lifeRows.filter((_, j) => j !== i),
                                        )
                                    }
                                >
                                    Hapus
                                </Button>
                            </div>
                        ))}
                        <Button
                            type="button"
                            variant="outline"
                            className="h-10 w-fit"
                            onClick={() =>
                                setLifeRows([...lifeRows, toLifeRow()])
                            }
                        >
                            <Plus /> Kategori
                        </Button>
                    </div>
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                defaultLifeAmount === '' ||
                                defaultRateAmount === '' ||
                                lifeRows.length === 0 ||
                                lifeRows.some(
                                    (r) =>
                                        r.name.trim() === '' ||
                                        r.life_amount === '' ||
                                        r.rate_amount === '' ||
                                        Number(r.life_amount) < 1 ||
                                        Number(r.rate_amount) < 1,
                                )
                            }
                            onClick={() =>
                                router.put(
                                    '/assets/category-lives',
                                    {
                                        default_life_amount: defaultLifeAmount,
                                        default_life_unit: defaultLifeUnit,
                                        default_rate_mode: defaultRateMode,
                                        default_rate_amount: defaultRateAmount,
                                        categories: lifeRows.map((r) => ({
                                            name: r.name.trim(),
                                            life_amount: Number(r.life_amount),
                                            life_unit: r.life_unit,
                                            rate_mode: r.rate_mode,
                                            rate_amount: Number(r.rate_amount),
                                        })),
                                    },
                                    {
                                        ...opts,
                                        onSuccess: () => setLivesOpen(false),
                                    },
                                )
                            }
                        >
                            Simpan depresiasi
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {form && (
                <Modal
                    open
                    onClose={() => {
                        setForm(null);
                        setNewCategory(false);
                    }}
                    title={form.id ? 'Ubah aset' : 'Tambah aset'}
                    className="sm:max-w-xl"
                >
                    <FormGroup title="Barang">
                        <Field label="Nama" error={errors?.name}>
                            <Input
                                className="h-11"
                                value={form.name}
                                placeholder="mis. Mesin espresso"
                                onChange={(e) =>
                                    setForm({ ...form, name: e.target.value })
                                }
                            />
                        </Field>
                        <div className="grid grid-cols-2 gap-3">
                            <Field
                                label="Kategori"
                                error={errors?.category}
                                hint={
                                    form.category && !newCategory
                                        ? lifeFor(form.category).label
                                        : newCategory
                                          ? 'Kategori baru pakai aturan default; bisa diubah di Atur depresiasi'
                                          : 'Pilih atau buat kategori baru'
                                }
                            >
                                {newCategory ? (
                                    <div className="grid gap-2">
                                        <Input
                                            className="h-11"
                                            placeholder="Nama kategori baru"
                                            value={form.category}
                                            maxLength={40}
                                            onChange={(e) =>
                                                setForm({
                                                    ...form,
                                                    category: e.target.value,
                                                })
                                            }
                                        />
                                        <button
                                            type="button"
                                            className="text-left text-sm text-muted-foreground underline"
                                            onClick={() => {
                                                setNewCategory(false);
                                                setForm({
                                                    ...form,
                                                    category:
                                                        categoryDefaults[0]
                                                            ?.name ?? '',
                                                });
                                            }}
                                        >
                                            Pilih dari daftar
                                        </button>
                                    </div>
                                ) : (
                                    <div className="grid gap-2">
                                        <Select
                                            value={form.category}
                                            onChange={(e) => {
                                                if (
                                                    e.target.value === '__new__'
                                                ) {
                                                    setNewCategory(true);
                                                    setForm({
                                                        ...form,
                                                        category: '',
                                                    });
                                                    return;
                                                }
                                                setForm({
                                                    ...form,
                                                    category: e.target.value,
                                                });
                                            }}
                                        >
                                            <option value="" disabled>
                                                Pilih kategori
                                            </option>
                                            {categoryDefaults.map((c) => (
                                                <option
                                                    key={c.name}
                                                    value={c.name}
                                                >
                                                    {c.name}
                                                </option>
                                            ))}
                                            <option value="__new__">
                                                + Buat kategori baru…
                                            </option>
                                        </Select>
                                    </div>
                                )}
                            </Field>
                            <Field
                                label="Kode aset"
                                hint="Dibuat otomatis, tidak bisa diubah"
                            >
                                <Input
                                    className="h-11 bg-muted"
                                    value={form.code || 'Otomatis (AST-xxxx)'}
                                    readOnly
                                    disabled
                                />
                            </Field>
                            <Field label="Merek">
                                <Input
                                    className="h-11"
                                    value={form.brand}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            brand: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Model">
                                <Input
                                    className="h-11"
                                    value={form.model}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            model: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="No. seri">
                                <Input
                                    className="h-11"
                                    value={form.serial}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            serial: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                    </FormGroup>
                    <FormGroup title="Pembelian dan kondisi">
                        <div className="grid grid-cols-2 gap-3">
                            <Field
                                label="Jumlah unit"
                                hint={
                                    form.id
                                        ? 'Ubah lewat Detail → Ubah jumlah, supaya pecah, hilang, atau beli lagi tercatat.'
                                        : undefined
                                }
                            >
                                <Input
                                    className="h-11"
                                    type="number"
                                    min={1}
                                    value={form.quantity}
                                    readOnly={Boolean(form.id)}
                                    disabled={Boolean(form.id)}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            quantity:
                                                e.target.value === ''
                                                    ? ''
                                                    : Number(e.target.value),
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Tanggal beli">
                                <Input
                                    className="h-11"
                                    type="date"
                                    value={form.purchased_on}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            purchased_on: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Harga per unit">
                                <MoneyInput
                                    value={form.purchase_price}
                                    onChange={(v) =>
                                        setForm({ ...form, purchase_price: v })
                                    }
                                />
                            </Field>
                            <Field label="Lokasi">
                                <Input
                                    className="h-11"
                                    value={form.location}
                                    placeholder="mis. Bar, Dapur, Gudang"
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            location: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Kondisi">
                                <Select
                                    value={form.condition}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            condition: e.target.value,
                                        })
                                    }
                                >
                                    {conditions.map((c) => (
                                        <option key={c.key} value={c.key}>
                                            {c.label}
                                        </option>
                                    ))}
                                </Select>
                            </Field>
                        </div>
                        <Field label="Catatan">
                            <Input
                                className="h-11"
                                value={form.notes}
                                onChange={(e) =>
                                    setForm({ ...form, notes: e.target.value })
                                }
                            />
                        </Field>
                    </FormGroup>
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                form.name.trim() === '' ||
                                form.category.trim() === '' ||
                                form.quantity === ''
                            }
                            onClick={() => {
                                const body = {
                                    name: form.name,
                                    category: form.category,
                                    brand: form.brand || null,
                                    model: form.model || null,
                                    serial: form.serial || null,
                                    quantity: form.quantity,
                                    purchase_price: form.purchase_price || 0,
                                    purchased_on: form.purchased_on || null,
                                    location: form.location || null,
                                    condition: form.condition,
                                    notes: form.notes || null,
                                };
                                const o = {
                                    ...opts,
                                    onSuccess: () => setForm(null),
                                };

                                if (form.id) {
                                    router.put(`/assets/${form.id}`, body, o);
                                } else {
                                    router.post('/assets', body, o);
                                }
                            }}
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {log && (
                <Modal
                    open
                    onClose={() => setLog(null)}
                    title={`Riwayat ${log.asset.name}`}
                    description="Servis, perbaikan, pindah lokasi, atau catatan."
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Jenis">
                            <Select
                                value={log.type}
                                onChange={(e) =>
                                    setLog({ ...log, type: e.target.value })
                                }
                            >
                                {serviceLogTypes.map((t) => (
                                    <option key={t.key} value={t.key}>
                                        {t.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field label="Tanggal">
                            <Input
                                className="h-11"
                                type="date"
                                value={log.happened_on}
                                onChange={(e) =>
                                    setLog({
                                        ...log,
                                        happened_on: e.target.value,
                                    })
                                }
                            />
                        </Field>
                        <Field label="Biaya (Rp)">
                            <MoneyInput
                                value={log.cost}
                                onChange={(v) => setLog({ ...log, cost: v })}
                            />
                        </Field>
                        <Field
                            label="Kondisi sesudahnya"
                            hint="Kosong = tidak berubah"
                        >
                            <Select
                                value={log.condition}
                                onChange={(e) =>
                                    setLog({
                                        ...log,
                                        condition: e.target.value,
                                    })
                                }
                            >
                                <option value="">Tidak berubah</option>
                                {conditions.map((c) => (
                                    <option key={c.key} value={c.key}>
                                        {c.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </div>
                    {log.type === 'move' && (
                        <Field label="Lokasi baru">
                            <Input
                                className="h-11"
                                value={log.location}
                                onChange={(e) =>
                                    setLog({ ...log, location: e.target.value })
                                }
                            />
                        </Field>
                    )}
                    <Field label="Catatan">
                        <Input
                            className="h-11"
                            value={log.note}
                            onChange={(e) =>
                                setLog({ ...log, note: e.target.value })
                            }
                        />
                    </Field>
                    <FormFooter>
                        <Button
                            className="h-12"
                            onClick={() =>
                                router.post(
                                    `/assets/${log.asset.id}/logs`,
                                    {
                                        type: log.type,
                                        happened_on: log.happened_on,
                                        cost: log.cost || 0,
                                        note: log.note || null,
                                        condition: log.condition || null,
                                        location:
                                            log.type === 'move'
                                                ? log.location || null
                                                : null,
                                    },
                                    { ...opts, onSuccess: () => setLog(null) },
                                )
                            }
                        >
                            Simpan riwayat
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {qtyChange && (
                <Modal
                    open
                    onClose={() => setQtyChange(null)}
                    title={`Ubah jumlah ${qtyChange.asset.name}`}
                    description={`Sekarang ${qtyChange.asset.quantity} unit. Catat alasan supaya sisa aset jelas.`}
                >
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="Arah">
                            <Select
                                value={qtyChange.direction}
                                onChange={(e) => {
                                    const direction = e.target.value as
                                        | 'in'
                                        | 'out';
                                    setQtyChange({
                                        ...qtyChange,
                                        direction,
                                        reason:
                                            direction === 'out'
                                                ? 'broken'
                                                : 'restock',
                                    });
                                }}
                            >
                                <option value="out">Kurangi</option>
                                <option value="in">Tambah</option>
                            </Select>
                        </Field>
                        <Field label="Alasan">
                            <Select
                                value={qtyChange.reason}
                                onChange={(e) =>
                                    setQtyChange({
                                        ...qtyChange,
                                        reason: e.target.value,
                                    })
                                }
                            >
                                {(qtyChange.direction === 'out'
                                    ? qtyOutReasons
                                    : qtyInReasons
                                ).map((r) => (
                                    <option key={r.key} value={r.key}>
                                        {r.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        <Field label="Jumlah unit">
                            <Input
                                className="h-11"
                                type="number"
                                min={1}
                                value={qtyChange.qty}
                                onChange={(e) =>
                                    setQtyChange({
                                        ...qtyChange,
                                        qty:
                                            e.target.value === ''
                                                ? ''
                                                : Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                        <Field label="Tanggal">
                            <Input
                                className="h-11"
                                type="date"
                                value={qtyChange.happened_on}
                                onChange={(e) =>
                                    setQtyChange({
                                        ...qtyChange,
                                        happened_on: e.target.value,
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <Field label="Catatan">
                        <Input
                            className="h-11"
                            value={qtyChange.note}
                            placeholder="mis. pecah di bar, 3 gelas"
                            onChange={(e) =>
                                setQtyChange({
                                    ...qtyChange,
                                    note: e.target.value,
                                })
                            }
                        />
                    </Field>
                    {qtyChange.qty !== '' && qtyChange.qty > 0 && (
                        <p className="text-sm text-muted-foreground">
                            Sisa setelah disimpan:{' '}
                            {qtyChange.direction === 'out'
                                ? qtyChange.asset.quantity - qtyChange.qty
                                : qtyChange.asset.quantity + qtyChange.qty}{' '}
                            unit
                            {qtyChange.direction === 'out' &&
                                qtyChange.qty === qtyChange.asset.quantity &&
                                ' · aset ditandai tidak dipakai'}
                        </p>
                    )}
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                qtyChange.qty === '' ||
                                qtyChange.qty < 1 ||
                                (qtyChange.direction === 'out' &&
                                    qtyChange.qty > qtyChange.asset.quantity)
                            }
                            onClick={() =>
                                router.post(
                                    `/assets/${qtyChange.asset.id}/quantity`,
                                    {
                                        direction: qtyChange.direction,
                                        reason: qtyChange.reason,
                                        qty: qtyChange.qty,
                                        happened_on: qtyChange.happened_on,
                                        note: qtyChange.note || null,
                                    },
                                    {
                                        ...opts,
                                        onSuccess: () => setQtyChange(null),
                                    },
                                )
                            }
                        >
                            Simpan jumlah
                        </Button>
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
