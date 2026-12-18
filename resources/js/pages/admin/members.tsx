import { Head, router, usePage } from '@inertiajs/react';
import { Download, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Switch } from '@/components/pos/switch';
import {
    Field,
    PageHeader,
    ResponsiveTable,
    Select,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';

type Member = {
    id: number;
    name: string;
    phone: string;
    email: string | null;
    instagram: string | null;
    tiktok: string | null;
    facebook: string | null;
    address: string | null;
    birth_date: string | null;
    gender: string | null;
    occupation: string | null;
    allergies: string | null;
    notes: string | null;
    marketing_consent: boolean;
    source: string;
    visits: number;
    total_spent: number;
    points: number;
    last_visit_at: string | null;
    joined_at: string | null;
};
type Page = {
    data: Member[];
    prev_page_url: string | null;
    next_page_url: string | null;
    current_page: number;
    last_page: number;
    total: number;
};
type Config = {
    fields: Record<string, 'optional' | 'required'>;
    points_enabled: boolean;
};
type Detail = {
    ledger: {
        id: number;
        type: string;
        points: number;
        note: string | null;
        at: string;
    }[];
    orders: {
        id: number;
        number: string;
        total: number;
        status: string;
        date: string;
    }[];
};

const FIELD_LABEL: Record<string, string> = {
    birth_date: 'Tanggal lahir',
    email: 'Email',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    gender: 'Jenis kelamin',
    occupation: 'Pekerjaan',
    address: 'Alamat atau kota',
    allergies: 'Alergi atau pantangan',
};
const SOURCE: Record<string, string> = {
    qr: 'QR meja',
    cashier: 'Kasir',
    admin: 'Admin',
};
const TYPE: Record<string, string> = {
    earn: 'Dapat poin',
    redeem: 'Tukar poin',
    adjust: 'Penyesuaian',
    reversal: 'Dikembalikan',
};
const opts = { preserveScroll: true };

export default function MembersPage({
    members,
    q,
    stats,
    config,
    canManage,
}: {
    members: Page;
    q: string;
    stats: {
        total: number;
        new_month: number;
        points: number;
        consent: number;
    };
    config: Config;
    canManage: boolean;
}) {
    const [editing, setEditing] = useState<Member | 'new' | null>(null);
    const [viewing, setViewing] = useState<Member | null>(null);
    const errors = usePage().props.errors as Record<string, string>;
    const first = Object.values(errors ?? {})[0];

    return (
        <>
            <Head title="Member" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Member"
                    subtitle="Pelanggan yang terdaftar, poin, dan riwayat belanjanya."
                    actions={
                        canManage ? (
                            <>
                                <Button
                                    asChild
                                    variant="outline"
                                    className="h-11"
                                >
                                    <a href="/admin/members-export?format=xlsx">
                                        <Download className="size-4" /> Unduh
                                        data
                                    </a>
                                </Button>
                                <Button
                                    className="h-11"
                                    onClick={() => setEditing('new')}
                                >
                                    <Plus className="size-4" /> Member
                                </Button>
                            </>
                        ) : undefined
                    }
                />
                {first && !editing && (
                    <p
                        role="alert"
                        className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
                    >
                        {first}
                    </p>
                )}
                <StatGrid>
                    <Stat emphasis label="Total member" value={stats.total} />
                    <Stat label="Baru bulan ini" value={stats.new_month} />
                    <Stat
                        label="Setuju terima promo"
                        value={stats.consent}
                        hint="Boleh dihubungi untuk promo"
                    />
                    {config.points_enabled && (
                        <Stat label="Poin beredar" value={stats.points} />
                    )}
                </StatGrid>

                <form
                    className="flex gap-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        router.get(
                            '/admin/members',
                            Object.fromEntries(
                                new FormData(e.currentTarget).entries(),
                            ),
                            { preserveState: true },
                        );
                    }}
                >
                    <div className="relative min-w-0 flex-1">
                        <Search className="absolute top-3.5 left-3 size-4 text-muted-foreground" />
                        <Input
                            name="q"
                            defaultValue={q}
                            className="h-11 pl-9"
                            placeholder="Cari nama atau nomor HP"
                            inputMode="search"
                        />
                    </div>
                    <Button className="h-11" type="submit">
                        Cari
                    </Button>
                </form>

                <ResponsiveTable
                    toolbar={false}
                    sortable={false}
                    empty={
                        q
                            ? 'Tidak ada member yang cocok.'
                            : 'Belum ada member. Pelanggan didaftarkan lewat kasir atau QR meja.'
                    }
                    headers={[
                        'Member',
                        'Poin',
                        'Kunjungan',
                        'Total belanja',
                        'Terakhir datang',
                        'Aksi',
                    ]}
                    numeric={[1, 2, 3]}
                    rows={members.data.map((m) => [
                        <span key="n" className="grid">
                            <b className="font-semibold">{m.name}</b>
                            <span className="text-sm text-muted-foreground tabular-nums">
                                {m.phone}
                            </span>
                        </span>,
                        config.points_enabled ? m.points : '-',
                        m.visits,
                        rupiah(m.total_spent),
                        m.last_visit_at ? dateId(m.last_visit_at) : '-',
                        <Button
                            key="a"
                            variant="outline"
                            className="h-11"
                            onClick={() => setViewing(m)}
                        >
                            Lihat
                        </Button>,
                    ])}
                />
                {members.last_page > 1 && (
                    <div className="flex items-center justify-between gap-3 text-sm">
                        <Button
                            variant="outline"
                            className="h-11"
                            disabled={!members.prev_page_url}
                            onClick={() =>
                                members.prev_page_url &&
                                router.get(members.prev_page_url, {}, opts)
                            }
                        >
                            Sebelumnya
                        </Button>
                        <span className="text-muted-foreground">
                            Halaman {members.current_page} dari{' '}
                            {members.last_page}
                        </span>
                        <Button
                            variant="outline"
                            className="h-11"
                            disabled={!members.next_page_url}
                            onClick={() =>
                                members.next_page_url &&
                                router.get(members.next_page_url, {}, opts)
                            }
                        >
                            Berikutnya
                        </Button>
                    </div>
                )}

                {viewing && (
                    <MemberDetail
                        member={
                            members.data.find((m) => m.id === viewing.id) ??
                            viewing
                        }
                        config={config}
                        canManage={canManage}
                        onClose={() => setViewing(null)}
                        onEdit={() => {
                            setEditing(viewing);
                            setViewing(null);
                        }}
                    />
                )}
                {editing && (
                    <MemberForm
                        key={editing === 'new' ? 'new' : editing.id}
                        member={editing === 'new' ? null : editing}
                        config={config}
                        onClose={() => setEditing(null)}
                    />
                )}
            </div>
        </>
    );
}

function Line({ label, value }: { label: string; value?: string | null }) {
    if (!value) {
        return null;
    }

    return (
        <div className="flex justify-between gap-4 border-b py-2 text-sm last:border-b-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium break-words">{value}</dd>
        </div>
    );
}

function MemberDetail({
    member: m,
    config,
    canManage,
    onClose,
    onEdit,
}: {
    member: Member;
    config: Config;
    canManage: boolean;
    onClose: () => void;
    onEdit: () => void;
}) {
    const [detail, setDetail] = useState<Detail | null>(null);
    const [adjusting, setAdjusting] = useState(false);
    const [points, setPoints] = useState('');
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let live = true;
        fetch(`/admin/members/${m.id}`, {
            headers: { Accept: 'application/json' },
        })
            .then((r) => r.json())
            .then((d: Detail) => live && setDetail(d))
            .catch(() => undefined);

        return () => {
            live = false;
        };
    }, [m.id, m.points]);

    const adjust = () => {
        setBusy(true);
        router.post(
            `/admin/members/${m.id}/points`,
            { points: Number(points), note },
            {
                ...opts,
                onSuccess: () => {
                    setAdjusting(false);
                    setPoints('');
                    setNote('');
                },
                onFinish: () => setBusy(false),
            },
        );
    };

    return (
        <Modal open onClose={onClose} title={m.name}>
            <div className="grid gap-4">
                <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="neutral">
                        {SOURCE[m.source] ?? m.source}
                    </Badge>
                    {m.marketing_consent && (
                        <Badge variant="success">Setuju promo</Badge>
                    )}
                </div>
                <dl className="rounded-xl border px-3">
                    <Line label="Nomor HP" value={m.phone} />
                    <Line label="Email" value={m.email} />
                    <Line label="Instagram" value={m.instagram} />
                    <Line label="TikTok" value={m.tiktok} />
                    <Line label="Facebook" value={m.facebook} />
                    <Line
                        label="Tanggal lahir"
                        value={m.birth_date ? dateId(m.birth_date) : null}
                    />
                    <Line
                        label="Jenis kelamin"
                        value={
                            m.gender === 'male'
                                ? 'Laki-laki'
                                : m.gender === 'female'
                                  ? 'Perempuan'
                                  : null
                        }
                    />
                    <Line label="Pekerjaan" value={m.occupation} />
                    <Line label="Alamat" value={m.address} />
                    <Line label="Alergi" value={m.allergies} />
                    <Line label="Catatan" value={m.notes} />
                    <Line
                        label="Bergabung"
                        value={m.joined_at ? dateId(m.joined_at) : null}
                    />
                </dl>
                <StatGrid>
                    <Stat label="Kunjungan" value={m.visits} />
                    <Stat label="Total belanja" value={rupiah(m.total_spent)} />
                    {config.points_enabled && (
                        <Stat emphasis label="Poin" value={m.points} />
                    )}
                </StatGrid>

                {config.points_enabled && (
                    <section className="grid gap-2">
                        <div className="flex items-center justify-between gap-3">
                            <h3 className="font-semibold">Riwayat poin</h3>
                            {canManage && !adjusting && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setAdjusting(true)}
                                >
                                    Sesuaikan poin
                                </Button>
                            )}
                        </div>
                        {adjusting && (
                            <div className="grid gap-3 rounded-xl border bg-muted/40 p-3">
                                <Field
                                    label="Jumlah poin"
                                    hint="Pakai minus untuk mengurangi, misalnya -20."
                                >
                                    <Input
                                        className="h-11"
                                        type="number"
                                        inputMode="numeric"
                                        value={points}
                                        onChange={(e) =>
                                            setPoints(e.target.value)
                                        }
                                    />
                                </Field>
                                <Field label="Alasan">
                                    <Input
                                        className="h-11"
                                        value={note}
                                        onChange={(e) =>
                                            setNote(e.target.value)
                                        }
                                    />
                                </Field>
                                <div className="grid grid-cols-2 gap-2">
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() => setAdjusting(false)}
                                    >
                                        Batal
                                    </Button>
                                    <Button
                                        className="h-11"
                                        disabled={
                                            busy ||
                                            !Number(points) ||
                                            note.trim() === ''
                                        }
                                        onClick={adjust}
                                    >
                                        Simpan
                                    </Button>
                                </div>
                            </div>
                        )}
                        {detail && detail.ledger.length === 0 && (
                            <p className="text-sm text-muted-foreground">
                                Belum ada riwayat poin.
                            </p>
                        )}
                        <ul className="divide-y rounded-xl border">
                            {(detail?.ledger ?? []).map((l) => (
                                <li
                                    key={l.id}
                                    className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                                >
                                    <span className="min-w-0">
                                        <b className="font-medium">
                                            {TYPE[l.type] ?? l.type}
                                        </b>
                                        <span className="block truncate text-muted-foreground">
                                            {l.note ?? ''} · {dateId(l.at)}
                                        </span>
                                    </span>
                                    <b
                                        className={`tabular-nums ${l.points < 0 ? 'text-destructive' : 'text-success'}`}
                                    >
                                        {l.points > 0 ? '+' : ''}
                                        {l.points}
                                    </b>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <section className="grid gap-2">
                    <h3 className="font-semibold">Order terakhir</h3>
                    {detail && detail.orders.length === 0 && (
                        <p className="text-sm text-muted-foreground">
                            Belum ada order yang tertaut.
                        </p>
                    )}
                    <ul className="divide-y rounded-xl border">
                        {(detail?.orders ?? []).map((o) => (
                            <li
                                key={o.id}
                                className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm"
                            >
                                <span>
                                    <b className="font-medium">{o.number}</b>
                                    <span className="block text-muted-foreground">
                                        {dateId(o.date)}
                                    </span>
                                </span>
                                <b className="tabular-nums">
                                    {rupiah(o.total)}
                                </b>
                            </li>
                        ))}
                    </ul>
                </section>

                {canManage && (
                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            variant="outline"
                            className="h-12 text-destructive"
                            onClick={() => {
                                if (
                                    confirm(
                                        `Hapus member ${m.name}? Riwayat order tetap ada, tetapi poinnya hilang.`,
                                    )
                                ) {
                                    router.delete(`/admin/members/${m.id}`, {
                                        ...opts,
                                        onSuccess: onClose,
                                    });
                                }
                            }}
                        >
                            Hapus
                        </Button>
                        <Button className="h-12" onClick={onEdit}>
                            Ubah data
                        </Button>
                    </div>
                )}
            </div>
        </Modal>
    );
}

function MemberForm({
    member,
    config,
    onClose,
}: {
    member: Member | null;
    config: Config;
    onClose: () => void;
}) {
    const [f, setF] = useState<Record<string, string | boolean>>({
        name: member?.name ?? '',
        phone: member?.phone ?? '',
        email: member?.email ?? '',
        instagram: member?.instagram ?? '',
        tiktok: member?.tiktok ?? '',
        facebook: member?.facebook ?? '',
        address: member?.address ?? '',
        birth_date: member?.birth_date ?? '',
        gender: member?.gender ?? '',
        occupation: member?.occupation ?? '',
        allergies: member?.allergies ?? '',
        notes: member?.notes ?? '',
        marketing_consent: member?.marketing_consent ?? false,
    });
    const [busy, setBusy] = useState(false);
    const errors = usePage().props.errors as Record<string, string>;
    const set = (k: string, v: string | boolean) => setF({ ...f, [k]: v });
    // The admin may edit every field the owner switched on, and also any value a guest already gave.
    const shown = Object.keys(FIELD_LABEL).filter(
        (k) => config.fields[k] || (member && member[k as keyof Member]),
    );
    const save = () => {
        setBusy(true);
        const done = {
            ...opts,
            onSuccess: onClose,
            onFinish: () => setBusy(false),
        };

        if (member) {
            router.put(`/admin/members/${member.id}`, f, done);
        } else {
            router.post('/admin/members', f, done);
        }
    };
    const input = (k: string) => {
        if (k === 'birth_date') {
            return (
                <Input
                    className="h-11"
                    type="date"
                    value={String(f[k])}
                    onChange={(e) => set(k, e.target.value)}
                />
            );
        }

        if (k === 'gender') {
            return (
                <Select
                    value={String(f[k])}
                    onChange={(e) => set(k, e.target.value)}
                >
                    <option value="">-</option>
                    <option value="female">Perempuan</option>
                    <option value="male">Laki-laki</option>
                </Select>
            );
        }

        return (
            <Input
                className="h-11"
                type={k === 'email' ? 'email' : 'text'}
                value={String(f[k])}
                onChange={(e) => set(k, e.target.value)}
            />
        );
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={member ? `Ubah ${member.name}` : 'Member baru'}
        >
            <div className="grid gap-4">
                <Field label="Nama">
                    <Input
                        className="h-11"
                        value={String(f.name)}
                        autoFocus
                        onChange={(e) => set('name', e.target.value)}
                    />
                </Field>
                <Field
                    label="Nomor HP"
                    hint="Dipakai untuk mengenali member. Awalan +62 atau 0 sama saja."
                >
                    <Input
                        className="h-11"
                        type="tel"
                        inputMode="tel"
                        value={String(f.phone)}
                        onChange={(e) => set('phone', e.target.value)}
                    />
                    {errors.phone && (
                        <p className="text-sm text-destructive">
                            {errors.phone}
                        </p>
                    )}
                </Field>
                {shown.map((k) => (
                    <Field key={k} label={FIELD_LABEL[k]}>
                        {input(k)}
                    </Field>
                ))}
                <Field label="Catatan internal">
                    <Input
                        className="h-11"
                        value={String(f.notes)}
                        onChange={(e) => set('notes', e.target.value)}
                    />
                </Field>
                <label className="flex items-center gap-3 text-sm">
                    <Switch
                        label="Setuju terima promo"
                        checked={Boolean(f.marketing_consent)}
                        onChange={(v) => set('marketing_consent', v)}
                    />
                    Setuju dihubungi untuk promo
                </label>
                {errors.name && (
                    <p className="text-sm text-destructive">{errors.name}</p>
                )}
                <Button
                    className="h-12"
                    disabled={
                        !String(f.name).trim() ||
                        !String(f.phone).trim() ||
                        busy
                    }
                    onClick={save}
                >
                    {member ? 'Simpan perubahan' : 'Tambah member'}
                </Button>
            </div>
        </Modal>
    );
}
