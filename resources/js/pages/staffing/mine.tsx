import { Head, Link, router, usePage } from '@inertiajs/react';
import { ChevronLeft, ChevronRight, ScanFace } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
    FaceClock,
    ShiftMismatch,
    ShiftPicker,
} from '@/components/pos/face-clock';
import type { Action, ShiftChoice } from '@/components/pos/face-clock';
import { Modal } from '@/components/pos/modal';
import { MonthCalendar } from '@/components/pos/month-calendar';
import { Field, PageHeader, Select, Stat, StatGrid } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, longshiftText, timeId } from '@/lib/format';
import { StaffingTabs } from '@/components/pos/section-tabs';

type Rec = {
    id: number;
    work_date: string;
    clock_in_at: string;
    clock_out_at: string | null;
    hours: number | null;
    late: number | null;
    method_in: string;
    shift: string | null;
    shift_id: number | null;
    claim_hours: number;
    shift_end: string | null;
    longshift: { hours: number; approved_hours: number; status: string } | null;
    in_reason: string | null;
    out_reason: string | null;
    review_status: string | null;
};
type Plan = {
    name: string;
    starts_at: string;
    ends_at: string;
    positions: string[];
};
type Props = {
    name: string;
    month: string;
    records: Rec[];
    planned: Record<string, Plan[]>;
    today: string;
    standard_hours: number;
    totals: {
        days: number;
        hours: number;
        late: number;
        late_minutes: number;
        long_hours: number;
        open: number;
    };
    requests: {
        id: number;
        work_date: string;
        kind: 'missing_out' | 'both' | 'shift';
        shift: string | null;
        clock_in: string | null;
        clock_out: string | null;
        reason: string;
        status: 'pending' | 'approved' | 'rejected';
        decision_note: string | null;
    }[];
    forgot: string[];
    reach_days: number;
    scheduled: Record<string, number[]>;
    open_since: string | null;
    can: { kiosk: boolean };
    clock: {
        allowed: boolean;
        enrolled: boolean;
        geofence: boolean;
        radius: number;
        shifts: ShiftChoice[];
        default_shift_id: number | null;
        scheduled_shift_ids: number[];
    };
};

const shiftMonth = (m: string, by: number) => {
    const d = new Date(`${m}-01T00:00:00`);
    d.setMonth(d.getMonth() + by);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};
const monthName = (m: string) =>
    new Date(`${m}-01T00:00:00`).toLocaleDateString('id-ID', {
        month: 'long',
        year: 'numeric',
    });
const since = (iso: string, now: number) => {
    const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));

    return `${Math.floor(m / 60)} jam ${m % 60} menit`;
};
const short = (t: string) => t.slice(0, 5);

export default function Mine({
    name,
    month,
    records,
    planned,
    today,
    standard_hours,
    totals,
    requests,
    forgot,
    reach_days,
    scheduled,
    open_since,
    can,
    clock,
}: Props) {
    const [now, setNow] = useState(Date.now());
    const [picked, setPicked] = useState<string | null>(null);
    const errors = usePage().props.errors as Record<string, string>;
    const [clocking, setClocking] = useState<Action | null>(null);
    const [shiftId, setShiftId] = useState<number | null>(null);
    const [ask, setAsk] = useState<{
        kind: 'missing_out' | 'both' | 'shift';
        work_date: string;
        shift_id: number | '';
        clock_in: string;
        clock_out: string;
        reason: string;
    } | null>(null);
    const defaultShift = clock.default_shift_id ?? clock.shifts[0]?.id ?? '';
    const shiftFor = (date: string) =>
        records.find((r) => r.work_date === date)?.shift_id ?? defaultShift;
    const dayMs = 86400000;
    const ymd = (d: Date) =>
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const minDate = ymd(
        new Date(new Date(`${today}T00:00:00`).getTime() - reach_days * dayMs),
    );
    useEffect(() => {
        const t = setInterval(() => setNow(Date.now()), 30000);

        return () => clearInterval(t);
    }, []);
    const go = (m: string) =>
        router.get('/attendance/mine', { month: m }, { preserveState: true });
    const byDay = (d: string) => records.filter((r) => r.work_date === d);
    const lsLabel = (r: Rec) =>
        r.longshift
            ? r.longshift.status === 'approved'
                ? `Longshift ${longshiftText(r.longshift.approved_hours, standard_hours)} disetujui`
                : r.longshift.status === 'rejected'
                  ? 'Longshift ditolak'
                  : `Longshift +${longshiftText(r.longshift.hours, standard_hours)} menunggu MOD`
            : null;

    return (
        <>
            <Head title="Absensi" />
            <div className="mx-auto grid w-full max-w-4xl grid-cols-1 gap-5 p-4 md:p-6">
                <StaffingTabs />
                <PageHeader
                    title="Absensi saya"
                    subtitle={name}
                    actions={
                        can.kiosk ? (
                            <Button asChild className="h-11">
                                <Link href="/attendance/kiosk">
                                    <ScanFace /> Buka layar absen
                                </Link>
                            </Button>
                        ) : undefined
                    }
                />

                <section className="grid gap-1 rounded-[14px] border bg-card p-5 text-center">
                    {open_since ? (
                        <>
                            <p className="text-sm text-muted-foreground">
                                Masuk pukul {timeId(open_since)}
                            </p>
                            <p className="font-display text-3xl font-semibold tabular-nums">
                                {since(open_since, now)}
                            </p>
                        </>
                    ) : (
                        <p className="text-xl font-semibold">Belum masuk</p>
                    )}
                    {clock.allowed && clock.enrolled && (
                        <Button
                            className="mx-auto mt-3 h-14 w-full max-w-xs text-lg"
                            onClick={() => {
                                setShiftId(null);
                                setClocking(open_since ? 'out' : 'in');
                            }}
                        >
                            {open_since ? 'Absen Pulang' : 'Absen Masuk'}
                        </Button>
                    )}
                    {clock.allowed &&
                        clock.enrolled &&
                        !open_since &&
                        forgot.length > 0 && (
                            <Button
                                variant="outline"
                                className="mx-auto mt-2 h-12 w-full max-w-xs"
                                onClick={() => {
                                    setShiftId(null);
                                    setClocking('out');
                                }}
                            >
                                Masih di tempat? Absen pulang
                            </Button>
                        )}
                    {clock.allowed && !clock.enrolled && (
                        <p className="mt-2 text-sm text-warning">
                            Wajah Anda belum terdaftar. Minta manager
                            mendaftarkannya, lalu tombol absen muncul di sini.
                        </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                        Absen memakai akun yang sedang login ({name}). Kamera
                        memeriksa bahwa wajahnya benar milik akun ini.
                        {clock.geofence
                            ? ` Harus berada dalam ${clock.radius} m dari kafe.`
                            : ''}
                    </p>
                </section>

                {forgot.length > 0 && (
                    <section
                        role="alert"
                        className="grid gap-2 rounded-[14px] border border-warning/40 bg-card p-4"
                    >
                        <p className="font-medium">
                            Belum absen pulang:{' '}
                            {forgot.map((d) => dateId(d)).join(', ')}
                        </p>
                        <p className="text-sm text-muted-foreground">
                            Ajukan lupa absen pulang dengan jam pulang yang
                            sebenarnya. Setelah itu absen masuk hari ini tetap
                            bisa. Yang menyetujui koreksi memutuskan pengajuan
                            ini.
                        </p>
                        <Button
                            className="h-11 w-fit"
                            onClick={() =>
                                setAsk({
                                    kind: 'missing_out',
                                    work_date: forgot[0],
                                    shift_id: shiftFor(forgot[0]),
                                    clock_in: '',
                                    clock_out: '',
                                    reason: '',
                                })
                            }
                        >
                            Ajukan koreksi
                        </Button>
                    </section>
                )}

                <section className="grid gap-2 rounded-[14px] border bg-card p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-semibold">Lupa absen?</h2>
                        <Button
                            variant="outline"
                            className="h-11"
                            onClick={() =>
                                setAsk({
                                    kind: 'missing_out',
                                    work_date: today,
                                    shift_id: shiftFor(today),
                                    clock_in: '',
                                    clock_out: '',
                                    reason: '',
                                })
                            }
                        >
                            Ajukan koreksi absen
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        Lupa absen masuk, lupa absen pulang, atau salah pilih
                        shift? Ajukan dengan alasan. Yang menyetujui koreksi
                        memutuskan. Bisa sampai {reach_days} hari ke belakang.
                    </p>
                    {requests.length > 0 && (
                        <ul className="grid gap-2 text-sm">
                            {requests.map((q) => (
                                <li
                                    key={q.id}
                                    className="grid gap-0.5 rounded-lg border p-3"
                                >
                                    <p className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-medium">
                                            {dateId(q.work_date)} ·{' '}
                                            {q.kind === 'both'
                                                ? `masuk ${q.clock_in}, pulang ${q.clock_out}`
                                                : q.kind === 'shift'
                                                  ? 'salah pilih shift'
                                                  : `pulang ${q.clock_out}`}
                                            {q.shift ? ` · ${q.shift}` : ''}
                                        </span>
                                        <span
                                            className={`rounded-full border px-2 py-0.5 text-xs ${q.status === 'approved' ? 'border-success/40 text-success' : q.status === 'rejected' ? 'border-danger/40 text-danger' : 'border-warning/40 text-warning'}`}
                                        >
                                            {q.status === 'approved'
                                                ? 'Disetujui'
                                                : q.status === 'rejected'
                                                  ? 'Ditolak'
                                                  : 'Menunggu MOD'}
                                        </span>
                                    </p>
                                    <p className="text-muted-foreground">
                                        {q.reason}
                                    </p>
                                    {q.decision_note && (
                                        <p className="text-muted-foreground">
                                            Catatan MOD: {q.decision_note}
                                        </p>
                                    )}
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                <div className="flex items-center gap-2">
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="Bulan sebelumnya"
                        onClick={() => go(shiftMonth(month, -1))}
                    >
                        <ChevronLeft />
                    </Button>
                    <h2 className="min-w-40 text-center text-lg font-semibold capitalize">
                        {monthName(month)}
                    </h2>
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="Bulan berikutnya"
                        onClick={() => go(shiftMonth(month, 1))}
                    >
                        <ChevronRight />
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11"
                        onClick={() => router.get('/attendance/mine')}
                    >
                        Bulan ini
                    </Button>
                </div>

                <StatGrid>
                    <Stat label="Hari hadir" value={totals.days} />
                    <Stat
                        label="Total jam kerja"
                        value={`${totals.hours} jam`}
                    />
                    <Stat
                        label="Terlambat"
                        value={`${totals.late} kali`}
                        hint={
                            totals.late
                                ? `Total ${totals.late_minutes} menit`
                                : 'Tidak pernah terlambat'
                        }
                    />
                    <Stat
                        label="Longshift disetujui"
                        value={longshiftText(totals.long_hours, standard_hours)}
                    />
                </StatGrid>

                <MonthCalendar
                    month={month}
                    today={today}
                    selected={picked}
                    onSelect={(d) => setPicked(picked === d ? null : d)}
                    render={(d) => {
                        const recs = byDay(d);
                        const plan = planned[d] ?? [];
                        const missed =
                            recs.length === 0 && plan.length > 0 && d < today;

                        return (
                            <>
                                {plan.map((p) => (
                                    <span
                                        key={p.name}
                                        className="truncate text-[10px] leading-tight text-muted-foreground"
                                    >
                                        <span className="hidden sm:inline">
                                            {p.name}{' '}
                                        </span>
                                        {short(p.starts_at)}–{short(p.ends_at)}
                                    </span>
                                ))}
                                {recs.map((r) => (
                                    <span
                                        key={r.id}
                                        className={`rounded px-1 text-[10px] leading-tight font-medium sm:text-xs ${r.clock_out_at ? 'bg-emerald-600/15 text-success' : 'bg-amber-600/15 text-warning'}`}
                                    >
                                        {timeId(r.clock_in_at)}–
                                        {r.clock_out_at
                                            ? timeId(r.clock_out_at)
                                            : '…'}
                                    </span>
                                ))}
                                {recs.some((r) => (r.late ?? 0) > 0) && (
                                    <span className="text-[10px] leading-tight text-warning">
                                        Telat
                                    </span>
                                )}
                                {recs.some((r) => r.longshift) && (
                                    <span className="text-[10px] leading-tight font-medium text-info">
                                        Longshift
                                    </span>
                                )}
                                {missed && (
                                    <span className="text-[10px] leading-tight text-danger">
                                        Tidak hadir
                                    </span>
                                )}
                            </>
                        );
                    }}
                />

                {picked && (
                    <section className="grid gap-2 rounded-[14px] border bg-card p-4">
                        <h3 className="font-semibold">{dateId(picked)}</h3>
                        {(planned[picked] ?? []).map((p) => (
                            <p
                                key={p.name}
                                className="text-sm text-muted-foreground"
                            >
                                Jadwal: {p.name} {short(p.starts_at)}–
                                {short(p.ends_at)}
                                {p.positions.length > 0 &&
                                    ` (${p.positions.join(' + ')})`}
                            </p>
                        ))}
                        {byDay(picked).length === 0 ? (
                            <p className="text-sm text-muted-foreground">
                                Tidak ada catatan absensi.
                            </p>
                        ) : (
                            byDay(picked).map((r) => (
                                <div
                                    key={r.id}
                                    className="grid gap-0.5 text-sm"
                                >
                                    <p>
                                        {r.shift ? `${r.shift} · ` : ''}
                                        Masuk <b>{timeId(r.clock_in_at)}</b> ·
                                        Pulang{' '}
                                        <b>
                                            {r.clock_out_at
                                                ? timeId(r.clock_out_at)
                                                : 'belum pulang'}
                                        </b>
                                        {r.hours !== null &&
                                            ` · ${r.hours} jam`}
                                    </p>
                                    {r.late !== null && (
                                        <p className="text-muted-foreground">
                                            {r.late > 0
                                                ? `Terlambat ${r.late} menit`
                                                : 'Tepat waktu'}
                                        </p>
                                    )}
                                    {(r.late ?? 0) > 0 && r.in_reason && (
                                        <p className="text-muted-foreground">
                                            Alasan terlambat: {r.in_reason}
                                        </p>
                                    )}
                                    {lsLabel(r) && (
                                        <p className="text-info">
                                            {lsLabel(r)}
                                        </p>
                                    )}
                                    {!r.longshift &&
                                        r.claim_hours >= 1 &&
                                        r.clock_out_at && (
                                            <div className="mt-2 grid gap-2">
                                                <p className="text-sm">
                                                    Pulang setelah jam akhir
                                                    shift. Longshift{' '}
                                                    {r.claim_hours} jam bisa
                                                    diajukan.
                                                </p>
                                                <Button
                                                    className="h-11 w-fit"
                                                    onClick={() =>
                                                        router.post(
                                                            '/attendance/longshift',
                                                            {
                                                                work_date:
                                                                    r.work_date,
                                                            },
                                                            {
                                                                preserveScroll: true,
                                                            },
                                                        )
                                                    }
                                                >
                                                    Ajukan longshift
                                                </Button>
                                            </div>
                                        )}
                                    {r.longshift?.status === 'rejected' &&
                                        r.claim_hours >= 1 && (
                                            <p className="text-xs text-muted-foreground">
                                                Pengajuan longshift hari ini
                                                ditolak. Hubungi MOD bila jam
                                                pulangnya berubah.
                                            </p>
                                        )}
                                </div>
                            ))
                        )}
                    </section>
                )}

                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                    <span>
                        <span className="mr-1 inline-block size-2 rounded-full bg-emerald-600" />
                        Sudah pulang
                    </span>
                    <span>
                        <span className="mr-1 inline-block size-2 rounded-full bg-amber-600" />
                        Belum pulang
                    </span>
                    <span>
                        Ketuk tanggal untuk rincian. Teks abu-abu = jadwal.
                    </span>
                </div>
            </div>

            {clocking && (
                <div className="fixed inset-0 z-50 overflow-y-auto bg-background p-4">
                    <div className="mx-auto max-w-xl">
                        {clocking === 'in' && shiftId === null ? (
                            <ShiftPicker
                                action={clocking}
                                name={name}
                                shifts={clock.shifts}
                                defaultShiftId={clock.default_shift_id}
                                scheduledShiftIds={clock.scheduled_shift_ids}
                                onPick={setShiftId}
                                onCancel={() => {
                                    setClocking(null);
                                    setShiftId(null);
                                }}
                            />
                        ) : (
                            <FaceClock
                                action={clocking}
                                title={`Absen ${clocking === 'in' ? 'Masuk' : 'Pulang'} · ${name}`}
                                scanUrl="/attendance/me/scan"
                                reasonUrl="/attendance/me/reason"
                                longshiftUrl="/attendance/longshift"
                                extra={
                                    shiftId
                                        ? { work_shift_type_id: shiftId }
                                        : undefined
                                }
                                geofence={clock.geofence}
                                onDone={() => {
                                    setClocking(null);
                                    setShiftId(null);
                                    router.reload();
                                }}
                            />
                        )}
                    </div>
                </div>
            )}

            {ask && (
                <Modal
                    open
                    onClose={() => setAsk(null)}
                    title="Ajukan koreksi absen"
                >
                    <div className="grid gap-2" role="radiogroup">
                        {(
                            [
                                [
                                    'missing_out',
                                    'Lupa absen pulang',
                                    'Saya sudah absen masuk tapi lupa absen pulang.',
                                ],
                                [
                                    'both',
                                    'Lupa absen masuk dan pulang',
                                    'Tidak ada catatan sama sekali pada hari itu.',
                                ],
                                [
                                    'shift',
                                    'Salah pilih shift',
                                    'Absen sudah tercatat, tapi shift yang dipilih keliru.',
                                ],
                            ] as const
                        ).map(([k, label, hint]) => (
                            <button
                                key={k}
                                type="button"
                                role="radio"
                                aria-checked={ask.kind === k}
                                onClick={() => setAsk({ ...ask, kind: k })}
                                className={`rounded-xl border p-3 text-left ${ask.kind === k ? 'border-primary bg-accent' : ''}`}
                            >
                                <span className="block font-medium">
                                    {label}
                                </span>
                                <span className="block text-xs text-muted-foreground">
                                    {hint}
                                </span>
                            </button>
                        ))}
                    </div>
                    <Field label="Tanggal">
                        <Input
                            className="h-11"
                            type="date"
                            min={minDate}
                            max={today}
                            value={ask.work_date}
                            onChange={(e) =>
                                setAsk({
                                    ...ask,
                                    work_date: e.target.value,
                                    shift_id: shiftFor(e.target.value),
                                })
                            }
                        />
                    </Field>
                    <Field label="Shift yang benar">
                        <Select
                            value={ask.shift_id}
                            onChange={(e) =>
                                setAsk({
                                    ...ask,
                                    shift_id: Number(e.target.value),
                                })
                            }
                        >
                            {clock.shifts.map((s) => (
                                <option key={s.id} value={s.id}>
                                    {s.name} · {s.starts_at}–{s.ends_at}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <ShiftMismatch
                        shiftId={ask.shift_id}
                        scheduledIds={scheduled[ask.work_date] ?? []}
                        shifts={clock.shifts}
                        when="tanggal itu"
                    />
                    {ask.kind !== 'shift' && (
                        <div className="grid grid-cols-2 gap-2">
                            {ask.kind === 'both' && (
                                <Field label="Jam masuk">
                                    <Input
                                        className="h-11"
                                        type="time"
                                        value={ask.clock_in}
                                        onChange={(e) =>
                                            setAsk({
                                                ...ask,
                                                clock_in: e.target.value,
                                            })
                                        }
                                    />
                                </Field>
                            )}
                            <Field label="Jam pulang">
                                <Input
                                    className="h-11"
                                    type="time"
                                    value={ask.clock_out}
                                    onChange={(e) =>
                                        setAsk({
                                            ...ask,
                                            clock_out: e.target.value,
                                        })
                                    }
                                />
                            </Field>
                        </div>
                    )}
                    <Field
                        label="Alasan (wajib)"
                        hint="Jelaskan kenapa lupa dan jam sebenarnya. MOD membaca ini."
                    >
                        <textarea
                            className="min-h-20 w-full rounded-xl border border-input bg-card p-3 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            value={ask.reason}
                            maxLength={200}
                            onChange={(e) =>
                                setAsk({ ...ask, reason: e.target.value })
                            }
                        />
                    </Field>
                    {Object.values(errors ?? {})[0] && (
                        <p role="alert" className="text-sm text-destructive">
                            {Object.values(errors)[0]}
                        </p>
                    )}
                    <Button
                        className="h-12"
                        disabled={
                            !ask.work_date ||
                            !ask.shift_id ||
                            (ask.kind !== 'shift' && !ask.clock_out) ||
                            (ask.kind === 'both' && !ask.clock_in) ||
                            ask.reason.trim().length < 5
                        }
                        onClick={() =>
                            router.post(
                                '/attendance/requests',
                                {
                                    kind: ask.kind,
                                    work_date: ask.work_date,
                                    work_shift_type_id: ask.shift_id,
                                    clock_in:
                                        ask.kind === 'both'
                                            ? ask.clock_in
                                            : undefined,
                                    clock_out:
                                        ask.kind === 'shift'
                                            ? undefined
                                            : ask.clock_out,
                                    reason: ask.reason,
                                },
                                {
                                    preserveScroll: true,
                                    onSuccess: () => setAsk(null),
                                },
                            )
                        }
                    >
                        Kirim pengajuan
                    </Button>
                </Modal>
            )}
        </>
    );
}
