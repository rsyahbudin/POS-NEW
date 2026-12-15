import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { api, ApiError } from '@/lib/api';
import { Field, PageHeader, Select } from '@/components/pos/ui';
import { SubNav, settingsTabs } from '@/components/pos/sub-nav';
import { ReceiptView } from '@/components/pos/receipt-view';
import { Button } from '@/components/ui/button';
import type { Receipt } from '@/types/pos';
import { Input } from '@/components/ui/input';
import { InfoNote, InfoTip } from '@/components/pos/info-tip';
import { Switch } from '@/components/pos/switch';
import { cn } from '@/lib/utils';
import { ImagePicker } from '@/components/pos/image-picker';

type Field_ = {
    key: string;
    type: 'bool' | 'int' | 'text' | 'time' | 'select' | 'secret' | 'list';
    label: string;
    hint: string;
    options?: [string, string][];
    min?: number;
    max?: number;
};
type CatalogTab = {
    key: string;
    label: string;
    groups: { title: string; fields: Field_[] }[];
};
type Props = {
    outlet: {
        name: string;
        address: string | null;
        npwp: string | null;
        logo: string | null;
        banner: string | null;
        tagline: string | null;
        opening_hours: string | null;
        phone: string | null;
        instagram: string | null;
        wifi_name: string | null;
        wifi_username: string | null;
        wifi_password: string | null;
        about: string | null;
        whatsapp: string | null;
        tiktok: string | null;
        facebook: string | null;
        website: string | null;
        maps_url: string | null;
        google_review_url: string | null;
        latitude: number | string | null;
        longitude: number | string | null;
    };
    settings: Record<string, string | number | boolean | null>;
    catalog: CatalogTab[];
};

export default function SettingsPage({ outlet, settings, catalog }: Props) {
    const [tab, setTab] = useState<string>('outlet');
    const errors = usePage().props.errors as Record<string, string>;
    const active = catalog.find((c) => c.key === tab);

    return (
        <>
            <Head title="Pengaturan" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Pengaturan"
                    subtitle="Opsi sistem yang jarang diubah. Diskon & promo serta metode bayar & pajak punya halaman sendiri di menu. Perubahan tercatat di audit log."
                />
                <SubNav tabs={settingsTabs} />
                <div className="flex flex-col items-start gap-4 lg:flex-row lg:gap-6">
                    <nav
                        aria-label="Bagian pengaturan"
                        className="flex w-full gap-1 overflow-x-auto rounded-[14px] border bg-card p-2 lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-visible"
                    >
                        {[
                            { id: 'outlet', label: 'Outlet' },
                            ...catalog.map((c) => ({
                                id: c.key,
                                label: c.label,
                            })),
                        ].map((t) => (
                            <button
                                key={t.id}
                                type="button"
                                aria-current={tab === t.id ? 'page' : undefined}
                                onClick={() => setTab(t.id)}
                                className={cn(
                                    'h-11 shrink-0 rounded-lg px-3 text-left text-sm font-semibold whitespace-nowrap',
                                    tab === t.id
                                        ? 'bg-accent text-accent-foreground'
                                        : 'text-foreground/80 hover:bg-muted',
                                )}
                            >
                                {t.label}
                            </button>
                        ))}
                    </nav>
                    <div className="grid min-w-0 flex-1 gap-5">
                        {Object.values(errors ?? {})[0] && (
                            <p
                                role="alert"
                                className="text-sm text-destructive"
                            >
                                {Object.values(errors)[0]}
                            </p>
                        )}
                        {tab === 'outlet' && <OutletForm outlet={outlet} />}
                        {active && (
                            <CatalogForm
                                key={active.key}
                                tab={active}
                                settings={settings}
                                outlet={outlet}
                            />
                        )}
                    </div>
                </div>
            </div>
        </>
    );
}

function Card({
    title,
    info,
    children,
}: {
    title: string;
    info?: string;
    children: ReactNode;
}) {
    return (
        <section className="overflow-hidden rounded-[14px] border bg-card">
            <h2 className="flex items-center gap-1.5 border-b px-4 py-3 font-semibold">
                {title}
                {info && <InfoTip label={`Info ${title}`}>{info}</InfoTip>}
            </h2>
            <div className="grid gap-4 p-4 sm:grid-cols-2">{children}</div>
        </section>
    );
}

/** A field that takes the whole row of a two-column card. */
function Wide({ children }: { children: ReactNode }) {
    return <div className="sm:col-span-2">{children}</div>;
}

function OutletForm({ outlet }: { outlet: Props['outlet'] }) {
    const [f, setF] = useState({
        name: outlet.name,
        address: outlet.address ?? '',
        npwp: outlet.npwp ?? '',
        logo: null as File | null,
        banner: null as File | null,
        remove_banner: false,
        tagline: outlet.tagline ?? '',
        opening_hours: outlet.opening_hours ?? '',
        phone: outlet.phone ?? '',
        instagram: outlet.instagram ?? '',
        wifi_name: outlet.wifi_name ?? '',
        wifi_username: outlet.wifi_username ?? '',
        wifi_password: outlet.wifi_password ?? '',
        about: outlet.about ?? '',
        whatsapp: outlet.whatsapp ?? '',
        tiktok: outlet.tiktok ?? '',
        facebook: outlet.facebook ?? '',
        website: outlet.website ?? '',
        maps_url: outlet.maps_url ?? '',
        google_review_url: outlet.google_review_url ?? '',
        latitude: outlet.latitude === null ? '' : String(outlet.latitude),
        longitude: outlet.longitude === null ? '' : String(outlet.longitude),
    });
    // what counts as "changed": every field plus the names of the picked photos
    const sig = (x: typeof f) =>
        JSON.stringify({
            ...x,
            logo: x.logo?.name ?? null,
            banner: x.banner?.name ?? null,
        });
    const [base, setBase] = useState(() => sig(f));
    const text = (
        key: keyof typeof f,
        label: string,
        hint?: string,
        ph?: string,
    ) => (
        <Field label={label} hint={hint}>
            <Input
                className="h-11"
                value={String(f[key] ?? '')}
                placeholder={ph}
                onChange={(e) => setF({ ...f, [key]: e.target.value })}
            />
        </Field>
    );

    return (
        <div className="grid max-w-3xl gap-4">
            <Card title="Profil outlet">
                {text('name', 'Nama outlet')}
                {text('npwp', 'NPWP (opsional)')}
                <Wide>{text('address', 'Alamat')}</Wide>
                <Wide>
                    <Field
                        label="Logo"
                        hint="Juga dipakai sebagai ikon tab browser dan ikon di layar utama HP."
                    >
                        <ImagePicker
                            file={f.logo}
                            current={outlet.logo}
                            recommend={{ w: 512, h: 512 }}
                            maxMb={4}
                            note="Disarankan persegi dengan latar polos. Otomatis diubah ke WebP, maks 800 px."
                            onChange={(logo) => setF({ ...f, logo })}
                        />
                    </Field>
                </Wide>
            </Card>
            <Card
                title="Tampil di halaman QR pelanggan"
                info="Semua kolom opsional. Yang diisi akan tampil sebagai banner dan tombol Info kafe di HP pelanggan."
            >
                <Wide>
                    <Field label="Banner">
                        <ImagePicker
                            aspect="aspect-[7/3]"
                            file={f.banner}
                            current={f.remove_banner ? null : outlet.banner}
                            recommend={{ w: 1400, h: 600 }}
                            note="Gambar lebar, mis. foto interior atau promo. Otomatis diubah ke WebP, maks 1400 px."
                            onChange={(banner) =>
                                setF({ ...f, banner, remove_banner: false })
                            }
                        />
                        {outlet.banner && (
                            <label className="mt-2 flex items-center gap-2 text-sm">
                                <input
                                    type="checkbox"
                                    className="size-4"
                                    checked={f.remove_banner}
                                    onChange={(e) =>
                                        setF({
                                            ...f,
                                            remove_banner: e.target.checked,
                                            banner: null,
                                        })
                                    }
                                />
                                Hapus banner
                            </label>
                        )}
                    </Field>
                </Wide>
                {text(
                    'tagline',
                    'Slogan singkat',
                    undefined,
                    'Mis. Kopi lokal, suasana hangat',
                )}
                {text(
                    'opening_hours',
                    'Jam buka',
                    undefined,
                    'Mis. Setiap hari 08.00–22.00',
                )}
                <Wide>
                    {text(
                        'about',
                        'Tentang kafe',
                        'Cerita singkat yang tampil di Info kafe pelanggan (maks. 400 huruf).',
                        'Mis. Kafe keluarga dengan biji kopi pilihan dari petani lokal.',
                    )}
                </Wide>
                {text('phone', 'Telepon', undefined, 'Mis. 0812-3456-7890')}
                {text(
                    'whatsapp',
                    'WhatsApp',
                    'Pelanggan bisa langsung chat. Boleh diawali 0 atau 62.',
                    'Mis. 0812-3456-7890',
                )}
                {text('instagram', 'Instagram', undefined, '@namakafe')}
                {text('tiktok', 'TikTok', undefined, '@namakafe')}
                {text(
                    'facebook',
                    'Facebook',
                    'Nama halaman atau link lengkap.',
                    'Mis. namakafe',
                )}
                {text('website', 'Website', undefined, 'namakafe.com')}
                <Wide>
                    {text(
                        'maps_url',
                        'Link Google Maps',
                        'Tempel link dari tombol Bagikan di Google Maps. Dipakai untuk tombol Petunjuk arah.',
                        'https://maps.app.goo.gl/...',
                    )}
                </Wide>
                <div className="grid gap-3 rounded-xl border p-3 sm:col-span-2">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                        Titik lokasi kafe
                        <InfoTip label="Info titik lokasi">
                            Dipakai untuk membatasi absen di sekitar kafe. Buka
                            halaman ini dari tablet atau HP yang berada di dalam
                            kafe, lalu tekan tombol di bawah. Perlu izin lokasi.
                        </InfoTip>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        {text('latitude', 'Latitude', undefined, '-6.2000000')}
                        {text(
                            'longitude',
                            'Longitude',
                            undefined,
                            '106.8166667',
                        )}
                    </div>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() => {
                            if (!navigator.geolocation) {
                                toast.error(
                                    'Perangkat ini tidak mendukung lokasi.',
                                );

                                return;
                            }
                            navigator.geolocation.getCurrentPosition(
                                (pos) => {
                                    setF((cur) => ({
                                        ...cur,
                                        latitude:
                                            pos.coords.latitude.toFixed(7),
                                        longitude:
                                            pos.coords.longitude.toFixed(7),
                                    }));
                                    toast.success(
                                        `Lokasi terbaca (akurasi sekitar ${Math.round(pos.coords.accuracy)} m). Tekan Simpan.`,
                                    );
                                },
                                () =>
                                    toast.error(
                                        'Lokasi tidak bisa dibaca. Izinkan lokasi di browser (butuh https).',
                                    ),
                                { enableHighAccuracy: true, timeout: 15000 },
                            );
                        }}
                    >
                        Pakai lokasi perangkat ini
                    </Button>
                </div>
                <Wide>
                    {text(
                        'google_review_url',
                        'Link review Google',
                        'Di Google Maps buka profil kafe, pilih Tulis ulasan, lalu salin linknya. Dipakai untuk ajakan review setelah pelanggan memesan.',
                        'https://g.page/r/.../review',
                    )}
                </Wide>
                {text('wifi_name', 'Nama WiFi')}
                {text(
                    'wifi_username',
                    'Username WiFi (opsional)',
                    'Isi hanya bila WiFi kafe meminta username dan password (halaman login). Kosongkan bila pelanggan cukup memilih WiFi lalu memasukkan password.',
                )}
                {text(
                    'wifi_password',
                    'Password WiFi',
                    'Ditampilkan ke pelanggan di Info kafe.',
                )}
            </Card>
            <SaveBar
                dirty={sig(f) !== base}
                onSave={() =>
                    router.post(
                        '/admin/settings/outlet',
                        {
                            ...f,
                            logo: f.logo ?? undefined,
                            banner: f.banner ?? undefined,
                            remove_banner: f.remove_banner ? 1 : 0,
                        },
                        {
                            forceFormData: true,
                            preserveScroll: true,
                            onSuccess: () => {
                                const next = {
                                    ...f,
                                    logo: null,
                                    banner: null,
                                    remove_banner: false,
                                };
                                setF(next);
                                setBase(sig(next));
                            },
                        },
                    )
                }
            />
        </div>
    );
}

function sampleReceipt(
    v: Record<string, string | number | boolean | null>,
    outlet: Props['outlet'],
): Receipt {
    const on = (k: string) => v[k] === true;

    return {
        copy: false,
        outlet: {
            name: outlet.name,
            address: outlet.address,
            npwp: on('receipt.show_npwp')
                ? (outlet.npwp ?? '00.000.000.0-000.000')
                : null,
        },
        header: v['receipt.header'] ? String(v['receipt.header']) : null,
        show_link: on('receipt.show_link'),
        order_number: 'ORD-261020-0001',
        label: null,
        is_split: false,
        date: '20 Okt 2026 12:30',
        cashier: on('receipt.show_cashier') ? 'Kasir' : null,
        table: on('receipt.show_table') ? 'I-1' : null,
        call_number: on('receipt.show_call_number') ? 'A-001' : null,
        items: [
            {
                name: 'Americano',
                qty: 2,
                unit_price: 27000,
                line_total: 54000,
                modifiers: ['Extra Shot'],
            },
            {
                name: 'Croissant',
                qty: 1,
                unit_price: 25000,
                line_total: 25000,
                modifiers: [],
            },
        ],
        subtotal: 79000,
        discount_total: 0,
        charges: [],
        rounding: 0,
        grand_total: 79000,
        payments: [
            { method: 'Tunai', amount: 79000, tendered: 100000, change: 21000 },
        ],
        change: 21000,
        footer: v['receipt.footer'] ? String(v['receipt.footer']) : null,
        public_url: 'https://contoh.com/r/01ABC',
    };
}

/** Stays at the bottom of the screen so Simpan is always in reach, however long the form is. */
function SaveBar({
    dirty,
    onSave,
    label = 'Simpan',
}: {
    dirty: boolean;
    onSave: () => void;
    label?: string;
}) {
    return (
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t bg-background px-4 py-3 md:-mx-6 md:px-6">
            <span
                className={cn(
                    'text-sm',
                    dirty ? 'text-warning' : 'text-muted-foreground',
                )}
            >
                {dirty ? 'Ada perubahan belum disimpan' : 'Tidak ada perubahan'}
            </span>
            <Button className="h-12 px-6" disabled={!dirty} onClick={onSave}>
                {label}
            </Button>
        </div>
    );
}

function CatalogForm({
    tab,
    settings,
    outlet,
}: {
    tab: CatalogTab;
    settings: Props['settings'];
    outlet: Props['outlet'];
}) {
    const fields = tab.groups.flatMap((g) => g.fields);
    const [v, setV] = useState<
        Record<string, string | number | boolean | null>
    >(
        Object.fromEntries(
            fields.map((f) => [
                f.key,
                settings[f.key] ?? (f.type === 'bool' ? false : ''),
            ]),
        ),
    );

    const dirty = fields.some((f) => {
        const saved = settings[f.key] ?? (f.type === 'bool' ? false : '');

        return String(v[f.key] ?? '') !== String(saved);
    });

    return (
        <div
            className={
                tab.key === 'pos'
                    ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,40rem)_380px]'
                    : ''
            }
        >
            <div className="grid max-w-3xl gap-4">
                {tab.groups.map((g) => (
                    <section
                        key={g.title}
                        className="overflow-hidden rounded-[14px] border bg-card"
                    >
                        <h2 className="border-b px-4 py-3 font-semibold">
                            {g.title}
                        </h2>
                        <div className="grid gap-x-4 gap-y-4 p-4 sm:grid-cols-2">
                            {g.fields.map((f) =>
                                f.type === 'bool' ? (
                                    <div
                                        key={f.key}
                                        className="flex items-center justify-between gap-3 sm:col-span-2 [&:not(:first-child)]:border-t [&:not(:first-child)]:pt-4"
                                    >
                                        <span className="flex min-w-0 items-center gap-1.5 text-sm font-medium">
                                            {f.label}
                                            <InfoTip label={`Info ${f.label}`}>
                                                {f.hint}
                                            </InfoTip>
                                        </span>
                                        <Switch
                                            label={f.label}
                                            checked={v[f.key] === true}
                                            onChange={(on) =>
                                                setV({ ...v, [f.key]: on })
                                            }
                                        />
                                    </div>
                                ) : (
                                    <Field
                                        key={f.key}
                                        label={f.label}
                                        hint={f.hint}
                                    >
                                        {f.type === 'select' ? (
                                            <Select
                                                value={String(v[f.key] ?? '')}
                                                onChange={(e) =>
                                                    setV({
                                                        ...v,
                                                        [f.key]: e.target.value,
                                                    })
                                                }
                                            >
                                                {f.options?.map(
                                                    ([val, label]) => (
                                                        <option
                                                            key={val}
                                                            value={val}
                                                        >
                                                            {label}
                                                        </option>
                                                    ),
                                                )}
                                            </Select>
                                        ) : (
                                            <Input
                                                className="h-11"
                                                type={
                                                    f.type === 'time'
                                                        ? 'time'
                                                        : f.type === 'int'
                                                          ? 'number'
                                                          : f.type === 'secret'
                                                            ? 'password'
                                                            : 'text'
                                                }
                                                min={f.min}
                                                max={f.max}
                                                value={String(v[f.key] ?? '')}
                                                onChange={(e) =>
                                                    setV({
                                                        ...v,
                                                        [f.key]: e.target.value,
                                                    })
                                                }
                                            />
                                        )}
                                    </Field>
                                ),
                            )}
                        </div>
                    </section>
                ))}
                {tab.key === 'notif' && <NotificationTests />}
                <SaveBar
                    dirty={dirty}
                    label="Simpan pengaturan"
                    onSave={() =>
                        router.post(
                            '/admin/settings',
                            {
                                values: Object.fromEntries(
                                    Object.entries(v).map(([k, x]) => [
                                        k,
                                        x === '' ? null : x,
                                    ]),
                                ),
                            },
                            { preserveScroll: true },
                        )
                    }
                />
            </div>
            {tab.key === 'pos' && (
                <aside
                    className="sticky top-4 rounded-2xl border bg-muted p-3"
                    aria-label="Pratinjau struk"
                >
                    <p className="mb-2 text-center text-xs font-medium text-muted-foreground">
                        Pratinjau struk
                    </p>
                    <div className="overflow-hidden rounded-xl border">
                        <ReceiptView r={sampleReceipt(v, outlet)} />
                    </div>
                </aside>
            )}
        </div>
    );
}

/** Sends a real test message to each channel; the form must be saved first because the server uses what is stored. */
function NotificationTests() {
    const [busy, setBusy] = useState<string | null>(null);
    const send = async (channel: string) => {
        setBusy(channel);

        try {
            const res = await api<{ message: string }>(
                'POST',
                '/admin/settings/test-notification',
                { channel },
            );
            toast.success(res.message);
        } catch (e) {
            toast.error(
                e instanceof ApiError ? e.message : 'Gagal mengirim tes.',
            );
        } finally {
            setBusy(null);
        }
    };

    return (
        <section className="grid gap-3 rounded-[14px] border bg-card p-4">
            <h2 className="font-semibold">Uji pengiriman</h2>
            <InfoNote>
                Simpan pengaturan di bawah dulu, lalu kirim pesan uji supaya
                token, email, atau nomor yang salah ketahuan sekarang.
            </InfoNote>
            <div className="flex flex-wrap gap-2">
                {[
                    ['telegram', 'Telegram'],
                    ['email', 'Email'],
                    ['whatsapp', 'WhatsApp'],
                ].map(([key, label]) => (
                    <Button
                        key={key}
                        type="button"
                        variant="outline"
                        className="h-11"
                        disabled={busy !== null}
                        onClick={() => void send(key)}
                    >
                        {busy === key ? 'Mengirim…' : `Kirim tes ke ${label}`}
                    </Button>
                ))}
            </div>
        </section>
    );
}
