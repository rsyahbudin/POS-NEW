import { Head, router, usePage } from '@inertiajs/react';
import {
    Briefcase,
    Download,
    Eye,
    EyeOff,
    FileSpreadsheet,
    Plus,
} from 'lucide-react';
import { useState } from 'react';
import { FaceCapture } from '@/components/pos/face-capture';
import { ImportDialog } from '@/components/pos/import-dialog';
import { FormFooter, FormGroup } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    PageHeader,
    ResponsiveTable,
    RowMenu,
    Select,
} from '@/components/pos/ui';
import { StationChips } from '@/components/pos/station-chips';
import { SubNav, accessTabs } from '@/components/pos/sub-nav';
import { useFeatures } from '@/hooks/use-features';
import { canImport, importPermissions } from '@/lib/can-import';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type U = {
    id: number;
    name: string;
    full_name: string | null;
    job_title: string | null;
    username: string;
    email: string | null;
    is_active: boolean;
    role: string | null;
    has_pin: boolean;
    pin_temp: boolean;
    pin_login: boolean;
    has_2fa: boolean;
    face_samples: number;
    station_ids: number[];
};

type Title = { id: number; name: string };

export default function UsersPage({
    users,
    roles,
    stations,
    face,
    canViewPins,
    jobTitles,
}: {
    users: U[];
    stations: { id: number; name: string }[];
    roles: { name: string; label: string; pin_login: boolean }[];
    face: boolean;
    canViewPins: boolean;
    jobTitles: Title[];
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const features = useFeatures();
    const perms = importPermissions(
        usePage().props.auth.user as { permissions?: string[] },
    );
    const [importing, setImporting] = useState(false);
    const [form, setForm] = useState<{
        id?: number;
        name: string;
        full_name: string;
        job_title: string;
        username: string;
        email: string;
        role: string;
        password: string;
        pin: string;
        station_ids: number[];
    } | null>(null);
    const pinOnly =
        !!form &&
        (form.pin.length === 6 || form.pin === '') &&
        !!roles.find((r) => r.name === form.role)?.pin_login;
    // null = hidden; otherwise the PIN of each user that can still be read (a PIN saved before this feature cannot).
    const [pins, setPins] = useState<Record<string, string | null> | null>(
        null,
    );
    const togglePins = async () => {
        if (pins) {
            setPins(null);

            return;
        }
        const res = await fetch('/admin/users/pins', {
            headers: { Accept: 'application/json' },
        });
        if (res.ok) {
            setPins((await res.json()) as Record<string, string | null>);
        }
    };
    const [faceOf, setFaceOf] = useState<U | null>(null);
    const [titles, setTitles] = useState(false);
    const [sec, setSec] = useState<{
        user: U;
        kind: 'password' | 'pin';
        value: string;
    } | null>(null);

    return (
        <>
            <Head title="User" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Manajemen user"
                    subtitle="User dinonaktifkan, tidak pernah dihapus. Hak akses tiap peran diatur di tab Peran & Akses."
                    actions={
                        <>
                            {canImport('users', perms) && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setImporting(true)}
                                >
                                    <FileSpreadsheet /> Impor Excel
                                </Button>
                            )}
                            {canViewPins && users.some((u) => u.pin_temp) && (
                                <Button
                                    asChild
                                    variant="outline"
                                    className="h-11"
                                >
                                    <a href="/admin/users/pins/export">
                                        <Download /> Unduh PIN sementara
                                    </a>
                                </Button>
                            )}
                            {canViewPins && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => void togglePins()}
                                >
                                    {pins ? <EyeOff /> : <Eye />}
                                    {pins ? 'Sembunyikan PIN' : 'Lihat PIN'}
                                </Button>
                            )}
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setTitles(true)}
                            >
                                <Briefcase /> Kelola jabatan
                            </Button>
                            <Button
                                className="h-11"
                                onClick={() =>
                                    setForm({
                                        name: '',
                                        full_name: '',
                                        job_title: '',
                                        username: '',
                                        email: '',
                                        role: 'cashier',
                                        password: '',
                                        pin: '',
                                        station_ids: [],
                                    })
                                }
                            >
                                <Plus /> User
                            </Button>
                        </>
                    }
                />
                <SubNav tabs={accessTabs} />
                {Object.values(errors ?? {})[0] && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}
                <ResponsiveTable
                    headers={[
                        'Nama',
                        'Peran',
                        'Jabatan',
                        'PIN',
                        ...(face ? ['Wajah'] : []),
                        '2FA',
                        'Status',
                        'Aksi',
                    ]}
                    empty="Belum ada user."
                    rows={users.map((u) => [
                        <span
                            key={u.id}
                            className={`flex items-center gap-2.5 font-semibold ${u.is_active ? '' : 'opacity-60'}`}
                        >
                            <span
                                aria-hidden
                                className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground text-xs font-bold text-background"
                            >
                                {u.name
                                    .split(/\s+/)
                                    .filter(Boolean)
                                    .slice(0, 2)
                                    .map((w) => w[0]?.toUpperCase())
                                    .join('')}
                            </span>
                            <span className="grid">
                                {u.name}
                                <span className="text-xs font-normal text-muted-foreground">
                                    {[u.full_name, u.username, u.email]
                                        .filter(Boolean)
                                        .join(' · ')}
                                </span>
                            </span>
                        </span>,
                        <Badge
                            key="r"
                            variant={
                                u.role === 'owner' || u.role === 'manager'
                                    ? 'info'
                                    : 'neutral'
                            }
                        >
                            {roles.find((r) => r.name === u.role)?.label ??
                                u.role}
                        </Badge>,
                        <span key="j" className="text-muted-foreground">
                            {u.job_title ?? '-'}
                        </span>,
                        pins && u.has_pin ? (
                            pins[String(u.id)] ? (
                                <span
                                    key="p"
                                    className="font-mono font-semibold tracking-widest"
                                >
                                    {pins[String(u.id)]}
                                </span>
                            ) : (
                                <span
                                    key="p"
                                    className="text-xs text-muted-foreground"
                                >
                                    PIN lama, belum tersimpan. Atur ulang
                                    PIN-nya
                                </span>
                            )
                        ) : u.has_pin ? (
                            u.pin_temp ? (
                                <span key="p" className="text-warning">
                                    Sementara
                                </span>
                            ) : (
                                'Sudah'
                            )
                        ) : u.pin_login ? (
                            <span key="p" className="text-warning">
                                Belum (belum bisa login)
                            </span>
                        ) : (
                            '-'
                        ),
                        ...(face
                            ? [
                                  u.face_samples > 0 ? (
                                      <Badge key="f" variant="success">
                                          Terdaftar
                                      </Badge>
                                  ) : (
                                      <Badge key="f" variant="warning">
                                          Belum
                                      </Badge>
                                  ),
                              ]
                            : []),
                        u.has_2fa ? 'Aktif' : '-',
                        u.is_active ? (
                            <Badge key="s" variant="success">
                                Aktif
                            </Badge>
                        ) : (
                            <Badge key="n" variant="neutral">
                                Nonaktif
                            </Badge>
                        ),
                        <span
                            key="a"
                            className="flex w-max items-center justify-end gap-1.5"
                        >
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-9"
                                onClick={() =>
                                    setForm({
                                        id: u.id,
                                        name: u.name,
                                        full_name: u.full_name ?? '',
                                        job_title: u.job_title ?? '',
                                        username: u.username,
                                        email: u.email ?? '',
                                        role: u.role ?? 'cashier',
                                        password: '',
                                        pin: '',
                                        station_ids: u.station_ids,
                                    })
                                }
                            >
                                Ubah
                            </Button>
                            <RowMenu
                                label={`Aksi lain untuk ${u.name}`}
                                items={[
                                    {
                                        label: 'Atur password',
                                        onSelect: () =>
                                            setSec({
                                                user: u,
                                                kind: 'password',
                                                value: '',
                                            }),
                                    },
                                    {
                                        label: 'Atur PIN',
                                        onSelect: () =>
                                            setSec({
                                                user: u,
                                                kind: 'pin',
                                                value: '',
                                            }),
                                    },
                                    face &&
                                        u.is_active && {
                                            label:
                                                u.face_samples > 0
                                                    ? 'Daftar ulang wajah'
                                                    : 'Daftarkan wajah',
                                            onSelect: () => setFaceOf(u),
                                        },
                                    face &&
                                        u.face_samples > 0 && {
                                            label: 'Hapus wajah',
                                            destructive: true,
                                            onSelect: () =>
                                                confirm(
                                                    `Hapus data wajah ${u.name}?`,
                                                ) &&
                                                router.delete(
                                                    `/attendance/faces/${u.id}`,
                                                    { preserveScroll: true },
                                                ),
                                        },
                                    {
                                        label: u.is_active
                                            ? 'Nonaktifkan'
                                            : 'Aktifkan',
                                        onSelect: () =>
                                            router.post(
                                                `/admin/users/${u.id}/toggle`,
                                                {},
                                                { preserveScroll: true },
                                            ),
                                    },
                                ]}
                            />
                        </span>,
                    ])}
                />
            </div>

            {faceOf && (
                <FaceCapture
                    person={faceOf}
                    onClose={() => setFaceOf(null)}
                    onDone={(samples) =>
                        router.post(
                            `/attendance/faces/${faceOf.id}`,
                            { consent: true, samples },
                            {
                                preserveScroll: true,
                                onFinish: () => setFaceOf(null),
                            },
                        )
                    }
                />
            )}

            {titles && (
                <JobTitles
                    titles={jobTitles}
                    users={users}
                    onClose={() => setTitles(false)}
                />
            )}

            {importing && (
                <ImportDialog
                    type="users"
                    onClose={() => setImporting(false)}
                    onDone={() => router.reload()}
                />
            )}

            {form && (
                <Modal
                    open
                    onClose={() => setForm(null)}
                    title={form.id ? 'Ubah user' : 'User baru'}
                >
                    <FormGroup title="Identitas">
                        <Field
                            label="Nama"
                            hint="Nama panggilan yang tampil di layar kasir, jadwal, dan absensi."
                        >
                            <Input
                                className="h-11"
                                value={form.name}
                                onChange={(e) =>
                                    setForm({ ...form, name: e.target.value })
                                }
                            />
                        </Field>
                        <Field
                            label="Nama lengkap"
                            hint="Opsional. Dipakai di laporan absensi yang diunduh."
                        >
                            <Input
                                className="h-11"
                                value={form.full_name}
                                maxLength={120}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        full_name: e.target.value,
                                    })
                                }
                            />
                        </Field>
                        <Field
                            label="Username"
                            hint="Dipakai owner dan manager untuk masuk. Huruf kecil, angka, titik, atau strip."
                        >
                            <Input
                                className="h-11"
                                value={form.username}
                                autoCapitalize="none"
                                spellCheck={false}
                                autoComplete="off"
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        username: e.target.value.toLowerCase(),
                                    })
                                }
                            />
                        </Field>
                        <Field
                            label="Email (opsional)"
                            hint="Hanya untuk tautan lupa password. Boleh dikosongkan."
                        >
                            <Input
                                className="h-11"
                                type="email"
                                value={form.email}
                                onChange={(e) =>
                                    setForm({ ...form, email: e.target.value })
                                }
                            />
                        </Field>
                        <Field
                            label="Jabatan"
                            hint="Posisi kerja di laporan absensi. Tidak mengubah izin. Daftarnya diatur lewat Kelola jabatan."
                        >
                            <Select
                                value={form.job_title}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        job_title: e.target.value,
                                    })
                                }
                            >
                                <option value="">Sama dengan nama peran</option>
                                {jobTitles.map((t) => (
                                    <option key={t.id} value={t.name}>
                                        {t.name}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                    </FormGroup>
                    <FormGroup title="Akses">
                        <Field label="Role">
                            <Select
                                value={form.role}
                                onChange={(e) =>
                                    setForm({ ...form, role: e.target.value })
                                }
                            >
                                {roles.map((r) => (
                                    <option key={r.name} value={r.name}>
                                        {r.label}
                                    </option>
                                ))}
                            </Select>
                        </Field>
                        {features.stockByStation && (
                            <Field
                                label="Station"
                                hint="Station tempat orang ini bekerja. Bila Pengaturan > Stok per station aktif, ia hanya menghitung dan membelanjakan bahan station-nya."
                            >
                                <StationChips
                                    stations={stations}
                                    value={form.station_ids}
                                    onChange={(station_ids) =>
                                        setForm({ ...form, station_ids })
                                    }
                                />
                            </Field>
                        )}
                        {!form.id && (
                            <>
                                <Field
                                    label={
                                        pinOnly
                                            ? 'Password (opsional)'
                                            : 'Password (min 8)'
                                    }
                                    hint={
                                        pinOnly
                                            ? 'Staf ini masuk dengan PIN, jadi password boleh kosong.'
                                            : undefined
                                    }
                                >
                                    <Input
                                        className="h-11"
                                        type="password"
                                        value={form.password}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                password: e.target.value,
                                            })
                                        }
                                        autoComplete="new-password"
                                    />
                                </Field>
                                <Field
                                    label="PIN 6 digit"
                                    hint="Staf (kasir, waiter, dapur): kosongkan, sistem membuat PIN sementara yang unik. Staf menggantinya sendiri saat masuk pertama kali. Manager/owner: dipakai menyetujui pembatalan & diskon. PIN harus unik per orang."
                                >
                                    <Input
                                        className="h-11"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={form.pin}
                                        onChange={(e) =>
                                            setForm({
                                                ...form,
                                                pin: e.target.value.replace(
                                                    /\D/g,
                                                    '',
                                                ),
                                            })
                                        }
                                    />
                                </Field>
                            </>
                        )}
                    </FormGroup>
                    <FormFooter>
                        <Button
                            className="h-12"
                            onClick={() => {
                                const o = {
                                    preserveScroll: true,
                                    onSuccess: () => setForm(null),
                                };
                                if (form.id) {
                                    router.put(
                                        `/admin/users/${form.id}`,
                                        form,
                                        o,
                                    );
                                } else {
                                    router.post(
                                        '/admin/users',
                                        { ...form, pin: form.pin || null },
                                        o,
                                    );
                                }
                            }}
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
            {sec && (
                <Modal
                    open
                    onClose={() => setSec(null)}
                    title={`${sec.kind === 'pin' ? 'Set PIN' : 'Reset password'} · ${sec.user.name}`}
                >
                    <Field
                        label={
                            sec.kind === 'pin'
                                ? 'PIN baru (6 digit)'
                                : 'Password baru (min 8)'
                        }
                    >
                        <Input
                            className="h-11"
                            type={sec.kind === 'pin' ? 'text' : 'password'}
                            inputMode={
                                sec.kind === 'pin' ? 'numeric' : undefined
                            }
                            maxLength={sec.kind === 'pin' ? 6 : 100}
                            value={sec.value}
                            onChange={(e) =>
                                setSec({
                                    ...sec,
                                    value:
                                        sec.kind === 'pin'
                                            ? e.target.value.replace(/\D/g, '')
                                            : e.target.value,
                                })
                            }
                        />
                    </Field>
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                sec.kind === 'pin'
                                    ? sec.value.length !== 6
                                    : sec.value.length < 8
                            }
                            onClick={() =>
                                router.post(
                                    `/admin/users/${sec.user.id}/${sec.kind}`,
                                    { [sec.kind]: sec.value },
                                    {
                                        preserveScroll: true,
                                        onSuccess: () => setSec(null),
                                    },
                                )
                            }
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}

/** Add, rename and remove the choices of the Jabatan field. A title in use cannot be removed. */
function JobTitles({
    titles,
    users,
    onClose,
}: {
    titles: Title[];
    users: U[];
    onClose: () => void;
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [name, setName] = useState('');
    const [editing, setEditing] = useState<Title | null>(null);
    const keep = { preserveScroll: true, preserveState: true };

    return (
        <Modal open onClose={onClose} title="Kelola jabatan">
            <form
                className="flex gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    const done = {
                        ...keep,
                        onSuccess: () => {
                            setName('');
                            setEditing(null);
                        },
                    };

                    if (editing) {
                        router.put(
                            `/admin/job-titles/${editing.id}`,
                            { name },
                            done,
                        );
                    } else {
                        router.post('/admin/job-titles', { name }, done);
                    }
                }}
            >
                <Input
                    className="h-11"
                    aria-label={
                        editing ? `Nama baru ${editing.name}` : 'Jabatan baru'
                    }
                    placeholder="Jabatan baru"
                    maxLength={60}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
                <Button type="submit" className="h-11" disabled={!name.trim()}>
                    {editing ? 'Simpan' : 'Tambah'}
                </Button>
            </form>
            {errors.name && (
                <p role="alert" className="text-sm text-destructive">
                    {errors.name}
                </p>
            )}
            <ul className="divide-y">
                {titles.map((t) => {
                    const used = users.filter(
                        (u) => u.job_title === t.name,
                    ).length;

                    return (
                        <li key={t.id} className="flex items-center gap-2 py-2">
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">
                                    {t.name}
                                </span>
                                <span className="text-xs text-muted-foreground">
                                    {used > 0
                                        ? `${used} user`
                                        : 'Belum dipakai'}
                                </span>
                            </span>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => {
                                    setEditing(t);
                                    setName(t.name);
                                }}
                            >
                                Ubah
                            </Button>
                            <Button
                                variant="outline"
                                className="h-11"
                                disabled={used > 0}
                                onClick={() =>
                                    confirm(`Hapus jabatan ${t.name}?`) &&
                                    router.delete(
                                        `/admin/job-titles/${t.id}`,
                                        keep,
                                    )
                                }
                            >
                                Hapus
                            </Button>
                        </li>
                    );
                })}
            </ul>
        </Modal>
    );
}
