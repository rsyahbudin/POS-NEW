import { Head, Link, router, usePage } from '@inertiajs/react';
import { Plus, ScanFace } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    PageHeader,
    ResponsiveTable,
    Select,
    Stat,
    StatGrid,
} from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ShiftMismatch } from '@/components/pos/face-clock';
import { dateId, longshiftText, timeId } from '@/lib/format';
import { StaffingTabs } from '@/components/pos/section-tabs';

type Rec = {
    id: number;
    user_id: number;
    name: string;
    work_date: string;
    clock_in_at: string;
    clock_out_at: string | null;
    method_in: string;
    shift: string | null;
    shift_id: number | null;
    note: string | null;
    hours: number | null;
    late: number | null;
    role: string | null;
    claim_hours: number;
    longshift: { hours: number; approved_hours: number; status: string } | null;
    in_reason: string | null;
    out_reason: string | null;
    in_flag: string | null;
    out_flag: string | null;
    review_status: string | null;
};
type Summary = {
    user_id: number;
    name: string;
    role: string | null;
    days: number;
    hours: number;
    late: number;
    late_minutes: number;
    long_hours: number;
    open: number;
};
type Props = {
    filters: { from: string; to: string; user_id: number | null };
    records: Rec[];
    summary: Summary[];
    on_duty: { name: string; since: string }[];
    absent: { name: string; shift: string; starts_at: string; late: number }[];
    people: { id: number; name: string }[];
    shifts: { id: number; name: string; starts_at: string; ends_at: string }[];
    schedules: Record<string, Record<string, number[]>>;
    grace: number;
    standard_hours: number;
};

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const monthStart = (by: number) => {
    const d = new Date();

    return ymd(new Date(d.getFullYear(), d.getMonth() + by, 1));
};
const monthEnd = (by: number) => {
    const d = new Date();

    return ymd(new Date(d.getFullYear(), d.getMonth() + by + 1, 0));
};
const hm = (iso: string | null) =>
    iso
        ? new Date(iso).toLocaleTimeString('en-GB', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
          })
        : '';

export default function Attendance({
    filters,
    records,
    summary,
    on_duty,
    absent,
    people,
    shifts,
    schedules,
    grace,
    standard_hours,
}: Props) {
    const errors = usePage().props.errors as Record<string, string>;
    const qs = new URLSearchParams({
        from: filters.from,
        to: filters.to,
    }).toString();
    const [form, setForm] = useState<{
        id?: number;
        user_id: number | '';
        date: string;
        clock_in: string;
        clock_out: string;
        shift_id: number | '';
        note: string;
    } | null>(null);
    const firstShift = shifts[0]?.id ?? '';
    const open = records.filter((r) => !r.clock_out_at).length;
    const late = records.filter((r) => (r.late ?? 0) > 0).length;
    const lateMin = summary.reduce((sum, p) => sum + p.late_minutes, 0);
    const hours = records.reduce((s, r) => s + (r.hours ?? 0), 0);
    const firstError = Object.values(errors ?? {})[0];

    return (
        <>
            <Head title="Absensi" />
            <div className="mx-auto grid w-full max-w-[1400px] grid-cols-1 gap-5 p-4 md:p-6">
                <StaffingTabs />
                <PageHeader
                    title="Rekap absensi"
                    subtitle={`Masuk sampai ${grace} menit setelah jam shift dianggap tepat waktu.`}
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <Link href="/attendance/faces">
                                    <ScanFace /> Wajah karyawan
                                </Link>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/attendance/export?${qs}&format=xlsx`}
                                >
                                    Unduh Excel
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a href={`/attendance/export?${qs}&format=pdf`}>
                                    Unduh PDF
                                </a>
                            </Button>
                            <Button
                                className="h-11"
                                onClick={() =>
                                    setForm({
                                        user_id: people[0]?.id ?? '',
                                        date: filters.to,
                                        clock_in: '08:00',
                                        clock_out: '',
                                        shift_id: firstShift,
                                        note: '',
                                    })
                                }
                            >
                                <Plus /> Tambah manual
                            </Button>
                        </>
                    }
                />
                {firstError && (
                    <p role="alert" className="text-sm text-destructive">
                        {firstError}
                    </p>
                )}
                <form
                    className="grid grid-cols-2 items-end gap-3 rounded-[14px] border bg-card p-3 sm:flex sm:flex-wrap [&>button]:col-span-2 sm:[&>button]:col-span-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        const d = new FormData(e.currentTarget);
                        router.get('/attendance', {
                            from: d.get('from'),
                            to: d.get('to'),
                            user_id: d.get('user_id') || undefined,
                        });
                    }}
                >
                    <Field label="Dari">
                        <Input
                            className="h-11"
                            type="date"
                            name="from"
                            defaultValue={filters.from}
                        />
                    </Field>
                    <Field label="Sampai">
                        <Input
                            className="h-11"
                            type="date"
                            name="to"
                            defaultValue={filters.to}
                        />
                    </Field>
                    <Field label="Karyawan">
                        <Select
                            name="user_id"
                            defaultValue={filters.user_id ?? ''}
                        >
                            <option value="">Semua karyawan</option>
                            {people.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Button className="h-11" type="submit">
                        Tampilkan
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() =>
                            router.get('/attendance', {
                                from: monthStart(0),
                                to: monthEnd(0),
                                user_id: filters.user_id ?? undefined,
                            })
                        }
                    >
                        Bulan ini
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-11"
                        onClick={() =>
                            router.get('/attendance', {
                                from: monthStart(-1),
                                to: monthEnd(-1),
                                user_id: filters.user_id ?? undefined,
                            })
                        }
                    >
                        Bulan lalu
                    </Button>
                </form>

                <StatGrid>
                    <Stat label="Sedang bekerja" value={on_duty.length} />
                    <Stat
                        label="Belum absen"
                        value={absent.length}
                        hint="Terjadwal tapi belum masuk"
                    />
                    <Stat
                        label="Terlambat"
                        value={`${late} kali`}
                        hint={late ? `Total ${lateMin} menit` : undefined}
                    />
                    <Stat
                        label="Belum pulang"
                        value={open}
                        hint={`${Math.round(hours * 10) / 10} jam kerja tercatat`}
                    />
                </StatGrid>

                <div className="grid gap-3 lg:grid-cols-2">
                    <section className="rounded-[14px] border bg-card p-4">
                        <h2 className="mb-2 font-semibold">
                            Sedang bekerja ({on_duty.length})
                        </h2>
                        {on_duty.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                Belum ada yang masuk.
                            </p>
                        ) : (
                            <ul className="grid gap-1 text-sm">
                                {on_duty.map((o) => (
                                    <li
                                        key={o.name + o.since}
                                        className="flex justify-between gap-3"
                                    >
                                        <span>{o.name}</span>
                                        <span className="text-muted-foreground">
                                            sejak {timeId(o.since)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                    <section className="rounded-[14px] border bg-card p-4">
                        <h2 className="mb-2 font-semibold">
                            Terjadwal tapi belum absen ({absent.length})
                        </h2>
                        {absent.length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                Semua yang terjadwal sudah absen.
                            </p>
                        ) : (
                            <ul className="grid gap-1 text-sm">
                                {absent.map((a) => (
                                    <li
                                        key={a.name + a.shift}
                                        className="flex justify-between gap-3"
                                    >
                                        <span>{a.name}</span>
                                        <span className="text-danger">
                                            {a.shift} {a.starts_at} · telat{' '}
                                            {a.late} menit
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </section>
                </div>

                <section className="grid gap-2">
                    <h2 className="font-semibold">Ringkasan per karyawan</h2>
                    <ResponsiveTable
                        headers={[
                            'Nama',
                            'Hari hadir',
                            'Total jam',
                            'Terlambat',
                            'Longshift',
                            'Belum pulang',
                            '',
                        ]}
                        numeric={[1, 2, 3, 4, 5]}
                        empty="Tidak ada absensi pada periode ini."
                        rows={summary.map((p) => [
                            <span key={p.user_id} className="font-medium">
                                {p.name}
                                {p.role && (
                                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                                        {p.role}
                                    </span>
                                )}
                            </span>,
                            p.days,
                            p.hours,
                            p.late
                                ? `${p.late}× · ${p.late_minutes} menit`
                                : '-',
                            p.long_hours
                                ? longshiftText(p.long_hours, standard_hours)
                                : '-',
                            p.open || '-',
                            <Button
                                key="f"
                                size="sm"
                                variant="ghost"
                                className="h-10"
                                onClick={() =>
                                    router.get('/attendance', {
                                        from: filters.from,
                                        to: filters.to,
                                        user_id: p.user_id,
                                    })
                                }
                            >
                                Lihat
                            </Button>,
                        ])}
                    />
                </section>

                <h2 className="font-semibold">
                    Rincian
                    {filters.user_id && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="ml-2 h-9"
                            onClick={() =>
                                router.get('/attendance', {
                                    from: filters.from,
                                    to: filters.to,
                                })
                            }
                        >
                            Tampilkan semua
                        </Button>
                    )}
                </h2>
                <ResponsiveTable
                    headers={[
                        'Tanggal',
                        'Nama',
                        'Shift',
                        'Masuk',
                        'Pulang',
                        'Jam',
                        'Terlambat',
                        'Longshift',
                        'Sumber',
                        'Catatan',
                        '',
                    ]}
                    numeric={[5]}
                    rows={records.map((r) => [
                        dateId(r.work_date),
                        r.name,
                        r.shift ?? '-',
                        timeId(r.clock_in_at),
                        r.clock_out_at
                            ? timeId(r.clock_out_at)
                            : 'Belum pulang',
                        r.hours ?? '-',
                        r.late === null
                            ? '-'
                            : r.late > 0
                              ? `${r.late} menit`
                              : 'Tepat waktu',
                        r.longshift
                            ? `+${r.longshift.hours}j ${r.longshift.status === 'approved' ? `disetujui ${r.longshift.approved_hours}j` : r.longshift.status === 'rejected' ? 'ditolak' : 'menunggu MOD'}`
                            : r.claim_hours >= 1
                              ? `${r.claim_hours}j belum diajukan`
                              : '-',
                        r.method_in === 'face'
                            ? 'Wajah'
                            : r.method_in === 'button'
                              ? 'Tombol'
                              : 'Manual',
                        <span key={`n${r.id}`} className="grid gap-0.5 text-xs">
                            {(r.late ?? 0) > 0 && r.in_reason && (
                                <span>Terlambat: {r.in_reason}</span>
                            )}
                            {r.note && (
                                <span className="text-muted-foreground">
                                    {r.note}
                                </span>
                            )}
                            {!((r.late ?? 0) > 0 && r.in_reason) &&
                                !r.note &&
                                '-'}
                        </span>,
                        <div key={r.id} className="flex gap-1">
                            <Button
                                size="sm"
                                variant="ghost"
                                className="h-10"
                                onClick={() =>
                                    setForm({
                                        id: r.id,
                                        user_id: r.user_id,
                                        date: r.work_date,
                                        clock_in: hm(r.clock_in_at),
                                        clock_out: hm(r.clock_out_at),
                                        shift_id: r.shift_id ?? firstShift,
                                        note: r.note ?? '',
                                    })
                                }
                            >
                                Koreksi
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="h-10"
                                onClick={() =>
                                    confirm(`Hapus absensi ${r.name}?`) &&
                                    router.delete(
                                        `/attendance/records/${r.id}`,
                                        { preserveScroll: true },
                                    )
                                }
                            >
                                Hapus
                            </Button>
                        </div>,
                    ])}
                />
            </div>

            {form && (
                <Modal
                    open
                    onClose={() => setForm(null)}
                    title={
                        form.id ? 'Koreksi absensi' : 'Tambah absensi manual'
                    }
                >
                    <Field label="Karyawan">
                        <Select
                            value={form.user_id}
                            disabled={!!form.id}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    user_id: Number(e.target.value),
                                })
                            }
                        >
                            {people.map((p) => (
                                <option key={p.id} value={p.id}>
                                    {p.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Tanggal">
                        <Input
                            className="h-11"
                            type="date"
                            value={form.date}
                            onChange={(e) =>
                                setForm({ ...form, date: e.target.value })
                            }
                        />
                    </Field>
                    <Field label="Shift">
                        <Select
                            value={form.shift_id}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    shift_id: Number(e.target.value),
                                })
                            }
                        >
                            {shifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.name} · {s.starts_at}–{s.ends_at}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <ShiftMismatch
                        shiftId={form.shift_id}
                        scheduledIds={
                            schedules[String(form.user_id)]?.[form.date] ?? []
                        }
                        shifts={shifts}
                        when="tanggal itu"
                    />
                    <div className="grid grid-cols-2 gap-2">
                        <Field label="Masuk">
                            <Input
                                className="h-11"
                                type="time"
                                value={form.clock_in}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        clock_in: e.target.value,
                                    })
                                }
                            />
                        </Field>
                        <Field
                            label="Pulang"
                            hint="Kosongkan bila belum pulang."
                        >
                            <Input
                                className="h-11"
                                type="time"
                                value={form.clock_out}
                                onChange={(e) =>
                                    setForm({
                                        ...form,
                                        clock_out: e.target.value,
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <Field label="Alasan koreksi (wajib)">
                        <Input
                            className="h-11"
                            value={form.note}
                            placeholder="mis. lupa absen pulang"
                            onChange={(e) =>
                                setForm({ ...form, note: e.target.value })
                            }
                        />
                    </Field>
                    <Button
                        className="h-12"
                        disabled={
                            !form.user_id ||
                            !form.clock_in ||
                            !form.shift_id ||
                            !form.note.trim()
                        }
                        onClick={() => {
                            const body = {
                                user_id: form.user_id,
                                date: form.date,
                                clock_in: form.clock_in,
                                clock_out: form.clock_out || null,
                                work_shift_type_id: form.shift_id,
                                note: form.note,
                            };
                            const o = {
                                preserveScroll: true,
                                onSuccess: () => setForm(null),
                            };
                            if (form.id) {
                                router.put(
                                    `/attendance/records/${form.id}`,
                                    body,
                                    o,
                                );
                            } else {
                                router.post('/attendance/records', body, o);
                            }
                        }}
                    >
                        Simpan
                    </Button>
                </Modal>
            )}
        </>
    );
}
