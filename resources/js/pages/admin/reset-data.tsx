import { Head, router, usePage } from '@inertiajs/react';
import { TriangleAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Field, PageHeader } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Group = {
    key: string;
    label: string;
    hint: string;
    count: number;
    requires: string[];
};
type Props = { groups: Group[]; locked: boolean; phrase: string };

export default function ResetData({ groups, locked, phrase }: Props) {
    const errors = usePage().props.errors as Record<string, string>;
    const [chosen, setChosen] = useState<string[]>(groups.map((g) => g.key));
    const [confirm, setConfirm] = useState('');
    const [password, setPassword] = useState('');
    const [resetStock, setResetStock] = useState(true);
    const [lock, setLock] = useState(true);
    const [busy, setBusy] = useState(false);

    // A group that others cannot be wiped without is pulled in by them, and stays ticked while they are.
    const pulledBy = useMemo(() => {
        const map: Record<string, string[]> = {};
        groups.forEach((g) => {
            if (chosen.includes(g.key)) {
                g.requires.forEach((need) => {
                    (map[need] ??= []).push(g.label);
                });
            }
        });

        return map;
    }, [groups, chosen]);
    const effective = useMemo(
        () => groups.filter((g) => chosen.includes(g.key) || pulledBy[g.key]),
        [groups, chosen, pulledBy],
    );
    const effectiveKeys = effective.map((g) => g.key);
    const toggle = (key: string) =>
        setChosen((c) =>
            c.includes(key) ? c.filter((k) => k !== key) : [...c, key],
        );
    const ready =
        !locked &&
        effective.length > 0 &&
        confirm.trim() === phrase &&
        password !== '';

    return (
        <>
            <Head title="Reset Data" />
            <div className="mx-auto grid w-full max-w-3xl gap-5 p-4 md:p-6">
                <PageHeader
                    title="Reset data latihan"
                    subtitle="Pilih data coba-coba yang mau dihapus sebelum toko buka. Hanya owner."
                />

                <p className="rounded-[14px] border bg-card p-4 text-sm text-muted-foreground">
                    Menu, resep, bahan, meja dan QR, user, peran, pengaturan,
                    pemasok, printer, metode bayar, pajak, diskon dan promo,
                    akun akuntansi, aset, dan jadwal <b>tidak pernah</b>{' '}
                    dihapus.
                </p>

                {locked ? (
                    <p
                        role="alert"
                        className="rounded-[14px] border border-warning bg-warning-soft p-4 text-sm"
                    >
                        Reset terkunci karena toko sudah resmi buka. Untuk
                        membukanya, matikan &quot;Kunci reset data
                        transaksi&quot; di Pengaturan › Keamanan.
                    </p>
                ) : (
                    <>
                        <fieldset className="grid gap-2 rounded-[14px] border bg-card p-4">
                            <legend className="px-1 font-display text-base font-semibold">
                                Yang mau dihapus
                            </legend>
                            {groups.map((g) => {
                                const forced = !!pulledBy[g.key];
                                const on = chosen.includes(g.key) || forced;

                                return (
                                    <label
                                        key={g.key}
                                        className={`flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border p-3 ${on ? 'border-primary bg-accent' : ''}`}
                                    >
                                        <input
                                            type="checkbox"
                                            className="mt-1 size-5 shrink-0"
                                            checked={on}
                                            disabled={forced}
                                            onChange={() => toggle(g.key)}
                                        />
                                        <span className="grid gap-0.5">
                                            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                                                {g.label}
                                                <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                                    {g.count} data
                                                </span>
                                            </span>
                                            <span className="text-xs text-muted-foreground">
                                                {g.hint}
                                            </span>
                                            {forced &&
                                                !chosen.includes(g.key) && (
                                                    <span className="text-xs font-medium text-warning">
                                                        Ikut terhapus bersama{' '}
                                                        {pulledBy[g.key].join(
                                                            ', ',
                                                        )}
                                                    </span>
                                                )}
                                        </span>
                                    </label>
                                );
                            })}
                            {effectiveKeys.includes('purchasing') && (
                                <label className="mt-1 flex min-h-11 items-center gap-3 rounded-xl border border-dashed p-3 text-sm">
                                    <input
                                        type="checkbox"
                                        className="size-5"
                                        checked={resetStock}
                                        onChange={(e) =>
                                            setResetStock(e.target.checked)
                                        }
                                    />
                                    Kosongkan juga stok bahan (isi lagi lewat
                                    stok opname saat toko buka)
                                </label>
                            )}
                        </fieldset>

                        <section className="grid gap-4 rounded-[14px] border border-destructive/40 bg-card p-4">
                            <p className="flex items-start gap-2 text-sm font-semibold text-destructive">
                                <TriangleAlert className="mt-0.5 size-5 shrink-0" />
                                Tidak bisa dibatalkan. Pastikan data yang
                                dipilih memang hanya data latihan.
                            </p>
                            <label className="flex min-h-11 items-center gap-3 text-sm">
                                <input
                                    type="checkbox"
                                    className="size-5"
                                    checked={lock}
                                    onChange={(e) => setLock(e.target.checked)}
                                />
                                Kunci tombol ini setelah reset (disarankan bila
                                toko langsung buka)
                            </label>
                            <Field
                                label={`Ketik: ${phrase}`}
                                error={errors?.confirm ?? errors?.groups}
                            >
                                <Input
                                    className="h-11"
                                    value={confirm}
                                    onChange={(e) => setConfirm(e.target.value)}
                                    autoComplete="off"
                                />
                            </Field>
                            <Field
                                label="Password Anda"
                                error={errors?.password}
                            >
                                <Input
                                    className="h-11"
                                    type="password"
                                    value={password}
                                    onChange={(e) =>
                                        setPassword(e.target.value)
                                    }
                                    autoComplete="current-password"
                                />
                            </Field>
                            <Button
                                variant="destructive"
                                className="h-12"
                                disabled={!ready || busy}
                                onClick={() =>
                                    router.post(
                                        '/admin/reset-data',
                                        {
                                            groups: effectiveKeys,
                                            confirm,
                                            password,
                                            reset_stock: resetStock,
                                            lock,
                                        },
                                        {
                                            preserveScroll: true,
                                            onStart: () => setBusy(true),
                                            onFinish: () => {
                                                setBusy(false);
                                                setPassword('');
                                            },
                                            onSuccess: () => setConfirm(''),
                                        },
                                    )
                                }
                            >
                                Hapus {effective.length} jenis data terpilih
                            </Button>
                        </section>
                    </>
                )}
            </div>
        </>
    );
}
