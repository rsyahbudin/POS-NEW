import { Head, Link, router } from '@inertiajs/react';
import { Copy, Plus } from 'lucide-react';
import { useState } from 'react';
import { FormFooter, FormGroup } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    PageHeader,
    ResponsiveTable,
    Select,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import {
    downloadText,
    macInstaller,
    windowsInstaller,
} from '@/lib/bridge-installers';
import { dateId, dateTimeSecId, timeId } from '@/lib/format';
import { Input } from '@/components/ui/input';
import { InfoNote } from '@/components/pos/info-tip';
import { SubNav, settingsTabs } from '@/components/pos/sub-nav';
import { useFeatures } from '@/hooks/use-features';

type PrinterRow = {
    id: number;
    name: string;
    roles: string[];
    station_id: number | null;
    is_checker: boolean;
    paper_width: number;
    copies: number;
    is_active: boolean;
    host: string | null;
    port: number;
};
type Bridge = {
    has_token: boolean;
    online: boolean;
    last_seen: string | null;
    url: string;
};
type Failed = {
    id: number;
    printer: string | null;
    kind: string;
    reference: string | null;
    error: string | null;
    at: string | null;
};
type Form = Omit<PrinterRow, 'id'> & { id?: number };

const empty: Form = {
    name: '',
    roles: ['receipt'],
    station_id: null,
    is_checker: false,
    paper_width: 58,
    copies: 1,
    is_active: true,
    host: null,
    port: 9100,
};

export default function PrintersPage({
    printers,
    stations,
    kinds,
    bridge,
    failed,
}: {
    printers: PrinterRow[];
    stations: { id: number; name: string }[];
    kinds: { key: string; label: string }[];
    bridge: Bridge;
    failed: Failed[];
}) {
    const features = useFeatures();
    const [token, setToken] = useState<string | null>(null);
    const [form, setForm] = useState<Form | null>(null);
    const label = (k: string) => kinds.find((x) => x.key === k)?.label ?? k;
    const stationName = (id: number | null) =>
        id ? (stations.find((s) => s.id === id)?.name ?? '') : '';

    const makeToken = async () => {
        if (
            bridge.has_token &&
            !confirm(
                'Token lama berhenti berlaku. Jembatan cetak yang sedang jalan harus diberi token baru. Lanjutkan?',
            )
        ) {
            return;
        }

        const res = await api<{ token: string }>(
            'POST',
            '/admin/printers/bridge-token',
        );
        setToken(res.token);
        router.reload({ only: ['bridge'] });
    };
    const command = `node print-bridge.mjs --url ${bridge.url} --token ${token ?? 'TOKEN'}`;
    const save = () => {
        if (!form) {
            return;
        }

        const opts = { preserveScroll: true, onSuccess: () => setForm(null) };

        if (form.id) {
            router.put(`/admin/printers/${form.id}`, { ...form }, opts);
        } else {
            router.post('/admin/printers', { ...form }, opts);
        }
    };

    return (
        <>
            <Head title="Printer" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Printer"
                    subtitle="Daftar printer dan apa yang dicetak masing-masing. Printer disambungkan ke perangkat di halaman Stasiun Cetak."
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <Link href="/print-station">Stasiun Cetak</Link>
                            </Button>
                            <Button
                                className="h-11"
                                onClick={() => setForm({ ...empty })}
                            >
                                <Plus /> Tambah printer
                            </Button>
                        </>
                    }
                />
                <SubNav tabs={settingsTabs} />

                <InfoNote>
                    Belum ada printer di sini = struk dicetak langsung dari
                    perangkat kasir (pengaturan printer di layar kasir). Setelah
                    ada printer, pesanan, bill, dan struk masuk antrean cetak
                    dan dicetak oleh perangkat yang membuka Stasiun Cetak, atau
                    oleh jembatan cetak bila printernya punya alamat IP. Printer
                    Bluetooth waiter jangan didaftarkan di sini: pairing di
                    tablet masing-masing agar pre-bill keluar dari printer
                    waiter yang menekannya. Tombol Cetak tes mengirim sampel
                    sesuai role (tiket station / bill / struk) tanpa membuat
                    order — pastikan jembatan atau Stasiun Cetak sedang menyala.
                </InfoNote>

                {printers.length === 0 ? (
                    <p className="rounded-[14px] border bg-card p-6 text-center text-sm text-muted-foreground">
                        Belum ada printer.
                    </p>
                ) : (
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18.75rem),1fr))] gap-3">
                        {printers.map((p) => (
                            <div
                                key={p.id}
                                className="grid min-w-0 gap-2 rounded-[14px] border bg-card p-4"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <strong className="min-w-0 break-words">
                                        {p.name} {p.paper_width} mm
                                    </strong>
                                    <Badge
                                        variant={
                                            p.is_active ? 'success' : 'neutral'
                                        }
                                    >
                                        {p.is_active ? 'Aktif' : 'Nonaktif'}
                                    </Badge>
                                </div>
                                <p className="text-[13px] text-muted-foreground">
                                    {p.host
                                        ? `LAN · ${p.host}:${p.port} · jembatan cetak`
                                        : 'Perangkat · lewat Stasiun cetak'}
                                    {` · ${p.copies}× salinan`}
                                </p>
                                <p className="text-[13px]">
                                    Mencetak: {p.roles.map(label).join(', ')}
                                    {features.stations &&
                                        p.roles.includes('ticket') &&
                                        ` · ${p.is_checker ? 'Checker (semua item)' : stationName(p.station_id) || 'Semua station'}`}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        variant="outline"
                                        className="h-11 w-fit"
                                        onClick={() => setForm({ ...p })}
                                    >
                                        Ubah
                                    </Button>
                                    {p.is_active && (
                                        <Button
                                            variant="outline"
                                            className="h-11 w-fit"
                                            onClick={() =>
                                                router.post(
                                                    `/admin/printers/${p.id}/test`,
                                                    {},
                                                    { preserveScroll: true },
                                                )
                                            }
                                        >
                                            Cetak tes
                                        </Button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                )}

                <section className="grid gap-3 rounded-[14px] border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                            <h2 className="font-semibold">
                                Jembatan cetak (printer LAN)
                            </h2>
                            <InfoNote>
                                iPad dan tablet Android tidak bisa mencetak ke
                                printer LAN. Jalankan jembatan di satu perangkat
                                yang selalu menyala di cafe (mini PC, Raspberry
                                Pi, laptop); ia mengambil antrean dari server
                                dan mengirimnya ke printer lewat IP.
                            </InfoNote>
                        </div>
                        <Badge variant={bridge.online ? 'success' : 'neutral'}>
                            {bridge.online
                                ? 'Terhubung'
                                : bridge.last_seen
                                  ? `Terakhir aktif ${dateId(bridge.last_seen)} ${timeId(bridge.last_seen)}`
                                  : bridge.has_token
                                    ? 'Belum pernah terhubung'
                                    : 'Belum disiapkan'}
                        </Badge>
                    </div>
                    <ol className="grid list-decimal gap-1 pl-5 text-sm">
                        <li>
                            Pasang{' '}
                            <a
                                className="underline"
                                href="https://nodejs.org"
                                target="_blank"
                                rel="noreferrer"
                            >
                                Node.js
                            </a>{' '}
                            versi 18 atau lebih baru di perangkat yang selalu
                            menyala di cafe (cukup sekali).
                        </li>
                        <li>
                            Beri IP tetap ke tiap printer LAN, tambahkan di
                            tabel di atas dengan alamat IP dan port 9100.
                        </li>
                        <li>
                            Buat token, lalu unduh installer untuk Windows atau
                            Mac dan jalankan satu kali. Sesudah itu jembatan
                            hidup sendiri setiap perangkat menyala, tanpa perlu
                            dibuka lagi.
                        </li>
                    </ol>
                    <div className="flex flex-wrap gap-2">
                        <Button
                            className="h-11"
                            onClick={() => void makeToken()}
                        >
                            {bridge.has_token
                                ? 'Buat token baru'
                                : 'Buat token'}
                        </Button>
                    </div>
                    {token && (
                        <div className="grid gap-3 rounded-lg bg-muted p-3">
                            <InfoNote>
                                Token hanya tampil sekali dan sudah ada di dalam
                                installer. Unduh sekarang sebelum menutup
                                halaman ini.
                            </InfoNote>
                            <div className="grid gap-1.5">
                                <div className="flex flex-wrap gap-2">
                                    <Button
                                        className="h-10 w-fit"
                                        onClick={() =>
                                            downloadText(
                                                'pasang-jembatan-cetak.bat',
                                                windowsInstaller(
                                                    bridge.url,
                                                    token,
                                                ),
                                            )
                                        }
                                    >
                                        Unduh installer Windows
                                    </Button>
                                    <Button
                                        className="h-10 w-fit"
                                        onClick={() =>
                                            downloadText(
                                                'pasang-jembatan-cetak.command',
                                                macInstaller(bridge.url, token),
                                            )
                                        }
                                    >
                                        Unduh installer Mac
                                    </Button>
                                </div>
                                <InfoNote>
                                    Windows: klik kanan file .bat, pilih Run as
                                    administrator, lalu Ya. Mac: buka Terminal,
                                    ketik <code>bash </code> (dengan spasi),
                                    seret file .command ke jendela Terminal,
                                    lalu tekan Enter.
                                </InfoNote>
                            </div>
                            <InfoNote>
                                Cara manual, dari folder jembatan:
                            </InfoNote>
                            <code className="text-sm break-all">{command}</code>
                            <Button
                                variant="outline"
                                className="h-10 w-fit"
                                onClick={() =>
                                    void navigator.clipboard.writeText(command)
                                }
                            >
                                <Copy /> Salin perintah
                            </Button>
                        </div>
                    )}
                </section>

                {failed.length > 0 && (
                    <section className="grid gap-2">
                        <h2 className="font-semibold">
                            Gagal dicetak lewat jembatan
                        </h2>
                        <ResponsiveTable
                            headers={[
                                'Waktu',
                                'Printer',
                                'Cetakan',
                                'Sebab',
                                'Aksi',
                            ]}
                            numeric={[]}
                            empty=""
                            rows={failed.map((j) => [
                                <span key="t" className="tabular-nums">
                                    {dateTimeSecId(j.at)}
                                </span>,
                                j.printer ?? '-',
                                `${j.kind} ${j.reference ?? ''}`,
                                j.error ?? '-',
                                <span key={j.id} className="flex justify-end">
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-9"
                                        onClick={() =>
                                            router.post(
                                                `/admin/printers/jobs/${j.id}/retry`,
                                                {},
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        Cetak ulang
                                    </Button>
                                </span>,
                            ])}
                        />
                    </section>
                )}
            </div>

            {form && (
                <Modal
                    open
                    onClose={() => setForm(null)}
                    title={form.id ? 'Ubah printer' : 'Tambah printer'}
                >
                    <FormGroup title="Printer">
                        <Field label="Nama printer">
                            <Input
                                className="h-11"
                                value={form.name}
                                placeholder="mis. Printer Bar"
                                onChange={(e) =>
                                    setForm({ ...form, name: e.target.value })
                                }
                            />
                        </Field>
                        <Field
                            label="Mencetak apa"
                            hint="Satu printer boleh mencetak beberapa hal. Centang semua yang dicetak printer ini."
                        >
                            <div className="grid gap-2">
                                {kinds.map((k) => (
                                    <label
                                        key={k.key}
                                        className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm"
                                    >
                                        <input
                                            type="checkbox"
                                            className="size-5"
                                            checked={form.roles.includes(k.key)}
                                            onChange={(e) =>
                                                setForm({
                                                    ...form,
                                                    roles: e.target.checked
                                                        ? [...form.roles, k.key]
                                                        : form.roles.filter(
                                                              (x) =>
                                                                  x !== k.key,
                                                          ),
                                                })
                                            }
                                        />
                                        {k.label}
                                    </label>
                                ))}
                            </div>
                        </Field>
                        {form.roles.includes('ticket') && (
                            <label className="flex min-h-11 items-start gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 size-5 shrink-0"
                                    checked={form.is_checker}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            is_checker: e.target.checked,
                                        })
                                    }
                                />
                                <span>
                                    Printer checker
                                    <span className="block text-muted-foreground">
                                        Menerima semua item tiap pesanan, dengan
                                        kotak [ ] untuk dicentang saat diantar.
                                    </span>
                                </span>
                            </label>
                        )}
                        {features.stations &&
                            !form.is_checker &&
                            form.roles.includes('ticket') && (
                                <Field
                                    label="Station"
                                    hint="Printer ini hanya mencetak pesanan dari station yang dipilih (mis. Bar atau Dapur)."
                                >
                                    <Select
                                        value={form.station_id ?? ''}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                station_id: e.target.value
                                                    ? Number(e.target.value)
                                                    : null,
                                            })
                                        }
                                    >
                                        <option value="">Semua station</option>
                                        {stations.map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.name}
                                            </option>
                                        ))}
                                    </Select>
                                </Field>
                            )}
                    </FormGroup>
                    <FormGroup title="Kertas">
                        <div className="grid grid-cols-2 gap-2">
                            <Field label="Lebar kertas">
                                <Select
                                    value={form.paper_width}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            paper_width: Number(e.target.value),
                                        })
                                    }
                                >
                                    <option value={58}>58 mm</option>
                                    <option value={80}>80 mm</option>
                                </Select>
                            </Field>
                            <Field label="Jumlah salinan">
                                <Input
                                    className="h-11"
                                    type="number"
                                    min={1}
                                    max={5}
                                    value={form.copies}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            copies: Math.max(
                                                1,
                                                Math.min(
                                                    5,
                                                    Number(e.target.value) || 1,
                                                ),
                                            ),
                                        })
                                    }
                                />
                            </Field>
                        </div>
                    </FormGroup>
                    <FormGroup title="Sambungan">
                        <div className="grid grid-cols-[1fr_6rem] gap-2">
                            <Field
                                label="Alamat IP printer LAN (opsional)"
                                hint="Isi untuk printer jaringan yang dilayani jembatan cetak. Kosongkan untuk printer yang tersambung ke perangkat (Bluetooth, USB, QZ Tray)."
                            >
                                <Input
                                    className="h-11"
                                    inputMode="decimal"
                                    value={form.host ?? ''}
                                    placeholder="192.168.1.50"
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            host: e.target.value.trim() || null,
                                        })
                                    }
                                />
                            </Field>
                            <Field label="Port">
                                <Input
                                    className="h-11"
                                    type="number"
                                    min={1}
                                    max={65535}
                                    value={form.port}
                                    onChange={(e) =>
                                        setForm({
                                            ...form,
                                            port:
                                                Number(e.target.value) || 9100,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                className="size-5"
                                checked={form.is_active}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        is_active: e.target.checked,
                                    })
                                }
                            />
                            Aktif
                        </label>
                    </FormGroup>
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                form.name.trim() === '' ||
                                form.roles.length === 0
                            }
                            onClick={save}
                        >
                            Simpan
                        </Button>
                        {form.id && (
                            <Button
                                variant="ghost"
                                className="h-11 text-destructive"
                                onClick={() =>
                                    confirm(`Hapus printer ${form.name}?`) &&
                                    router.delete(
                                        `/admin/printers/${form.id}`,
                                        {
                                            preserveScroll: true,
                                            onSuccess: () => setForm(null),
                                        },
                                    )
                                }
                            >
                                Hapus printer
                            </Button>
                        )}
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
