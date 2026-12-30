import { Head, router, usePage } from '@inertiajs/react';
import {
    Banknote,
    Globe,
    Landmark,
    CreditCard,
    Pencil,
    Percent,
    Plus,
    QrCode,
    Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { ComponentType } from 'react';
import { InfoNote } from '@/components/pos/info-tip';
import { Modal } from '@/components/pos/modal';
import { Switch } from '@/components/pos/switch';
import { Field, PageHeader, Select } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Acc = { id: number; name: string };
type PM = {
    id: number;
    name: string;
    type: string;
    account_id: number;
    fee_bp: number;
    is_active: boolean;
    at_cashier: boolean;
};
type Tax = {
    id: number;
    name: string;
    kind: string;
    rate_bp: number;
    sequence: number;
    base: string;
    is_inclusive: boolean;
    is_active: boolean;
};

const opts = { preserveScroll: true };

const TYPE_LABEL: Record<string, string> = {
    cash: 'Tunai',
    qris: 'QRIS',
    transfer: 'Transfer bank',
    card: 'Kartu (EDC)',
    online: 'Bayar online (gateway)',
};
const TYPE_ICON: Record<string, ComponentType<{ className?: string }>> = {
    cash: Banknote,
    qris: QrCode,
    transfer: Landmark,
    card: CreditCard,
    online: Globe,
};

const percentToBp = (percent: string): number =>
    Math.round(Number(percent.replace(',', '.')) * 100);
const ratePercent = (bp: number): string =>
    `${(bp / 100).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;

export default function PaymentsTaxPage({
    paymentMethods,
    cashAccounts,
    taxRules,
}: {
    paymentMethods: PM[];
    cashAccounts: Acc[];
    taxRules: Tax[];
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const first = Object.values(errors ?? {})[0];

    return (
        <>
            <Head title="Pembayaran & Pajak" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-6 p-4 md:p-6">
                <PageHeader
                    title="Pembayaran & pajak"
                    subtitle="Metode bayar beserta rekening penerimanya, lalu pajak dan service charge. Perubahan tercatat di audit log."
                />
                {first && (
                    <p
                        role="alert"
                        className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                    >
                        {first}
                    </p>
                )}
                <div className="grid items-start gap-8 2xl:grid-cols-2">
                    <Methods methods={paymentMethods} accounts={cashAccounts} />
                    <Taxes rules={taxRules} />
                </div>
            </div>
        </>
    );
}

function SectionHead({
    title,
    action,
    onAdd,
}: {
    title: string;
    action: string;
    onAdd: () => void;
}) {
    return (
        <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-bold">{title}</h2>
            <Button className="h-11" onClick={onAdd}>
                <Plus className="size-4" />
                {action}
            </Button>
        </div>
    );
}

function RowActions({
    name,
    onEdit,
    onDelete,
}: {
    name: string;
    onEdit: () => void;
    onDelete: () => void;
}) {
    return (
        <div className="flex items-center gap-1.5">
            <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={onEdit}
            >
                <Pencil className="size-4" />
                Ubah
            </Button>
            <Button
                type="button"
                variant="ghost"
                className="size-11 text-muted-foreground hover:text-destructive"
                aria-label={`Hapus ${name}`}
                onClick={onDelete}
            >
                <Trash2 className="size-4" />
            </Button>
        </div>
    );
}

function Methods({ methods, accounts }: { methods: PM[]; accounts: Acc[] }) {
    const [editing, setEditing] = useState<PM | 'new' | null>(null);
    const accountName = (id: number) =>
        accounts.find((a) => a.id === id)?.name ?? '—';

    return (
        <section className="grid gap-3">
            <SectionHead
                title="Metode bayar"
                action="Metode"
                onAdd={() => setEditing('new')}
            />
            {methods.length === 0 && (
                <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                    Belum ada metode bayar. Tambahkan minimal Tunai supaya kasir
                    bisa menerima pembayaran.
                </p>
            )}
            {methods.map((m) => {
                const Icon = TYPE_ICON[m.type] ?? Banknote;

                return (
                    <div
                        key={m.id}
                        className="grid gap-3 rounded-[14px] border bg-card p-4 sm:grid-cols-[1fr_auto] sm:items-center"
                    >
                        <div className="flex min-w-0 items-center gap-3">
                            <span
                                aria-hidden
                                className={`grid size-11 shrink-0 place-items-center rounded-xl ${m.is_active ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'}`}
                            >
                                <Icon className="size-5" />
                            </span>
                            <div className="min-w-0">
                                <p
                                    className={`font-semibold break-words ${m.is_active ? '' : 'text-muted-foreground'}`}
                                >
                                    {m.name}
                                </p>
                                <p className="text-sm text-muted-foreground">
                                    {TYPE_LABEL[m.type] ?? m.type}
                                    {(m.type === 'card' ||
                                        m.type === 'online') &&
                                        ` · biaya ${ratePercent(m.fee_bp)}`}{' '}
                                    · masuk ke {accountName(m.account_id)}
                                    {!m.at_cashier && ' · hanya untuk booking'}
                                </p>
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 sm:justify-end sm:border-t-0 sm:pt-0">
                            <span className="flex items-center gap-2 text-sm">
                                <Switch
                                    label={`Aktif: ${m.name}`}
                                    checked={m.is_active}
                                    onChange={(v) =>
                                        router.put(
                                            `/admin/payment-methods/${m.id}`,
                                            { ...m, is_active: v },
                                            opts,
                                        )
                                    }
                                />
                                {m.is_active ? 'Aktif' : 'Mati'}
                            </span>
                            <RowActions
                                name={m.name}
                                onEdit={() => setEditing(m)}
                                onDelete={() =>
                                    confirm(
                                        `Hapus metode ${m.name}? Yang sudah pernah dipakai pembayaran tidak bisa dihapus, matikan saja.`,
                                    ) &&
                                    router.delete(
                                        `/admin/payment-methods/${m.id}`,
                                        opts,
                                    )
                                }
                            />
                        </div>
                    </div>
                );
            })}
            {editing && (
                <MethodForm
                    key={editing === 'new' ? 'new' : editing.id}
                    method={editing === 'new' ? null : editing}
                    accounts={accounts}
                    onClose={() => setEditing(null)}
                />
            )}
        </section>
    );
}

function MethodForm({
    method,
    accounts,
    onClose,
}: {
    method: PM | null;
    accounts: Acc[];
    onClose: () => void;
}) {
    const [f, setF] = useState({
        name: method?.name ?? '',
        type: method?.type ?? 'qris',
        account_id: method?.account_id ?? accounts[0]?.id ?? 0,
        is_active: method?.is_active ?? true,
        at_cashier: method?.at_cashier ?? true,
    });
    const [mdr, setMdr] = useState(
        method ? String((method.fee_bp ?? 0) / 100) : '0',
    );
    const [busy, setBusy] = useState(false);
    const save = () => {
        setBusy(true);
        const payload = {
            ...f,
            fee_bp:
                f.type === 'card' || f.type === 'online'
                    ? percentToBp(mdr || '0')
                    : 0,
        };
        const done = {
            ...opts,
            onSuccess: onClose,
            onFinish: () => setBusy(false),
        };

        if (method) {
            router.put(`/admin/payment-methods/${method.id}`, payload, done);
        } else {
            router.post('/admin/payment-methods', payload, done);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={method ? `Ubah ${method.name}` : 'Metode baru'}
        >
            <div className="grid gap-4">
                <Field label="Nama">
                    <Input
                        className="h-11"
                        placeholder="mis. QRIS BCA"
                        value={f.name}
                        autoFocus
                        onChange={(e) => setF({ ...f, name: e.target.value })}
                    />
                </Field>
                <Field label="Jenis">
                    <Select
                        value={f.type}
                        onChange={(e) => setF({ ...f, type: e.target.value })}
                    >
                        {Object.entries(TYPE_LABEL).map(([v, l]) => (
                            <option key={v} value={v}>
                                {l}
                            </option>
                        ))}
                    </Select>
                </Field>
                {f.type === 'online' && (
                    <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
                        Dipakai otomatis untuk pembayaran dari QR meja lewat
                        Midtrans. Tidak muncul di kasir. Uangnya tercatat di
                        saldo gateway sampai dicairkan ke rekening Anda.
                    </p>
                )}
                {(f.type === 'card' || f.type === 'online') && (
                    <Field
                        label={
                            f.type === 'online'
                                ? 'Biaya gateway (%)'
                                : 'Potongan bank / MDR (%)'
                        }
                        hint="Boleh 0 kalau belum tahu: pembayaran EDC tetap tercatat penuh. Kalau nanti sudah tahu persen potongan banknya (mis. 0,7 atau 1,5), isi di sini. Berlaku untuk pembayaran berikutnya dan dicatat sebagai biaya."
                    >
                        <Input
                            className="h-11"
                            inputMode="decimal"
                            value={mdr}
                            onChange={(e) => setMdr(e.target.value)}
                        />
                    </Field>
                )}
                <Field
                    label="Uang masuk ke"
                    hint="Rekening atau kas yang menerima uangnya. Tambah rekening baru di Akuntansi › Akun."
                >
                    <Select
                        value={f.account_id}
                        onChange={(e) =>
                            setF({ ...f, account_id: Number(e.target.value) })
                        }
                    >
                        {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                                {a.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                <label className="flex items-center gap-3 text-sm">
                    <Switch
                        label="Aktif"
                        checked={f.is_active}
                        onChange={(v) => setF({ ...f, is_active: v })}
                    />
                    Aktif
                </label>
                {!['cash', 'online'].includes(f.type) && (
                    <label className="flex items-center gap-3 text-sm">
                        <Switch
                            label="Tampil di kasir"
                            checked={f.at_cashier}
                            onChange={(v) => setF({ ...f, at_cashier: v })}
                        />
                        Tampil di kasir (mati: hanya untuk booking)
                    </label>
                )}
                <Button
                    className="h-12"
                    disabled={!f.name.trim() || busy}
                    onClick={save}
                >
                    {method ? 'Simpan perubahan' : 'Tambah metode'}
                </Button>
            </div>
        </Modal>
    );
}

function Taxes({ rules }: { rules: Tax[] }) {
    const [editing, setEditing] = useState<Tax | 'new' | null>(null);

    return (
        <section className="grid gap-3">
            <SectionHead
                title="Pajak & service"
                action="Komponen"
                onAdd={() => setEditing('new')}
            />
            <InfoNote>
                Urutan hitung: Subtotal → Diskon → Service charge → Pajak. Belum
                memakai service charge atau pajak? Hapus saja yang tidak perlu,
                tambahkan lagi kapan pun dibutuhkan. Yang sudah tercatat di
                struk hanya bisa dimatikan supaya struk lama tetap benar.
            </InfoNote>
            {rules.length === 0 && (
                <p className="rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                    Belum ada pajak atau service charge. Tambahkan kalau kafe
                    memakainya.
                </p>
            )}
            {rules.map((r) => (
                <div
                    key={r.id}
                    className="grid gap-3 rounded-[14px] border bg-card p-4 sm:grid-cols-[1fr_auto] sm:items-center"
                >
                    <div className="flex min-w-0 items-center gap-3">
                        <span
                            aria-hidden
                            className={`grid size-11 shrink-0 place-items-center rounded-xl ${r.is_active ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'}`}
                        >
                            <Percent className="size-5" />
                        </span>
                        <div className="min-w-0">
                            <p
                                className={`font-semibold break-words ${r.is_active ? '' : 'text-muted-foreground'}`}
                            >
                                {r.name}{' '}
                                <span className="font-display tabular-nums">
                                    {ratePercent(r.rate_bp)}
                                </span>
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                                <Badge variant="neutral">
                                    {r.kind === 'service'
                                        ? 'Service charge'
                                        : 'Pajak'}
                                </Badge>
                                {r.is_inclusive
                                    ? 'Sudah termasuk di harga'
                                    : 'Ditambahkan ke tagihan'}
                            </p>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3 sm:justify-end sm:border-t-0 sm:pt-0">
                        <span className="flex items-center gap-2 text-sm">
                            <Switch
                                label={`Aktif: ${r.name}`}
                                checked={r.is_active}
                                onChange={(v) =>
                                    router.put(
                                        `/admin/tax-rules/${r.id}`,
                                        { ...r, is_active: v },
                                        opts,
                                    )
                                }
                            />
                            {r.is_active ? 'Aktif' : 'Mati'}
                        </span>
                        <RowActions
                            name={r.name}
                            onEdit={() => setEditing(r)}
                            onDelete={() =>
                                confirm(
                                    `Hapus ${r.name}? Yang sudah tercatat di struk tidak bisa dihapus, matikan saja.`,
                                ) &&
                                router.delete(`/admin/tax-rules/${r.id}`, opts)
                            }
                        />
                    </div>
                </div>
            ))}
            {editing && (
                <TaxForm
                    key={editing === 'new' ? 'new' : editing.id}
                    rule={editing === 'new' ? null : editing}
                    nextSequence={rules.length + 1}
                    onClose={() => setEditing(null)}
                />
            )}
        </section>
    );
}

function TaxForm({
    rule,
    nextSequence,
    onClose,
}: {
    rule: Tax | null;
    nextSequence: number;
    onClose: () => void;
}) {
    const [f, setF] = useState({
        name: rule?.name ?? '',
        kind: rule?.kind ?? 'tax',
        percent: rule ? String(rule.rate_bp / 100) : '10',
        sequence: rule?.sequence ?? nextSequence,
        base: rule?.base ?? 'cumulative',
        is_inclusive: rule?.is_inclusive ?? false,
        is_active: rule?.is_active ?? true,
    });
    const [busy, setBusy] = useState(false);
    const bp = percentToBp(f.percent);
    const save = () => {
        setBusy(true);
        const body = {
            name: f.name,
            kind: f.kind,
            rate_bp: bp,
            sequence: f.sequence,
            base: f.base,
            is_inclusive: f.is_inclusive,
            is_active: f.is_active,
        };
        const done = {
            ...opts,
            onSuccess: onClose,
            onFinish: () => setBusy(false),
        };

        if (rule) {
            router.put(`/admin/tax-rules/${rule.id}`, body, done);
        } else {
            router.post('/admin/tax-rules', body, done);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={rule ? `Ubah ${rule.name}` : 'Komponen baru'}
        >
            <div className="grid gap-4">
                <Field label="Nama">
                    <Input
                        className="h-11"
                        placeholder="mis. PPN atau Service Charge"
                        value={f.name}
                        autoFocus
                        onChange={(e) => setF({ ...f, name: e.target.value })}
                    />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                    <Field label="Jenis">
                        <Select
                            value={f.kind}
                            onChange={(e) =>
                                setF({ ...f, kind: e.target.value })
                            }
                        >
                            <option value="tax">Pajak</option>
                            <option value="service">Service charge</option>
                        </Select>
                    </Field>
                    <Field label="Tarif (%)">
                        <Input
                            className="h-11"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            max={100}
                            step="0.01"
                            value={f.percent}
                            onChange={(e) =>
                                setF({ ...f, percent: e.target.value })
                            }
                        />
                    </Field>
                </div>
                <label className="flex items-center gap-3 text-sm">
                    <input
                        type="checkbox"
                        className="size-5"
                        checked={f.is_inclusive}
                        onChange={(e) =>
                            setF({ ...f, is_inclusive: e.target.checked })
                        }
                    />
                    Sudah termasuk di harga menu
                </label>
                <label className="flex items-center gap-3 text-sm">
                    <Switch
                        label="Aktif"
                        checked={f.is_active}
                        onChange={(v) => setF({ ...f, is_active: v })}
                    />
                    Dipakai di order baru
                </label>
                <details className="rounded-xl border p-3 text-sm">
                    <summary className="cursor-pointer font-medium">
                        Pengaturan lanjutan
                    </summary>
                    <div className="mt-3 grid gap-3">
                        <Field label="Dihitung dari">
                            <Select
                                value={f.base}
                                onChange={(e) =>
                                    setF({ ...f, base: e.target.value })
                                }
                            >
                                <option value="after_discount">
                                    Subtotal setelah diskon
                                </option>
                                <option value="cumulative">
                                    Subtotal + komponen sebelumnya
                                </option>
                            </Select>
                        </Field>
                        <Field label="Urutan hitung">
                            <Input
                                className="h-11"
                                type="number"
                                min={0}
                                max={99}
                                value={f.sequence}
                                onChange={(e) =>
                                    setF({
                                        ...f,
                                        sequence: Number(e.target.value),
                                    })
                                }
                            />
                        </Field>
                    </div>
                </details>
                <Button
                    className="h-12"
                    disabled={!f.name.trim() || !Number.isFinite(bp) || busy}
                    onClick={save}
                >
                    {rule ? 'Simpan perubahan' : 'Tambah komponen'}
                </Button>
            </div>
        </Modal>
    );
}
