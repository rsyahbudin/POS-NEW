import { Head, Link, router, usePage } from '@inertiajs/react';
import { ChevronLeft, ChevronRight, ScanFace } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AttendanceFields } from '@/components/pos/attendance-fields';
import { FaceClock, ShiftPicker } from '@/components/pos/face-clock';
import type { Action, ShiftChoice } from '@/components/pos/face-clock';
import { FormFooter } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import { MonthCalendar } from '@/components/pos/month-calendar';
import {
    Field,
    PageHeader,
    Stat,
    StatGrid,
    TextArea,
} from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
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
        kind: 'missing_out' | 'both' | 'shift' | 'edit' | 'clear_out';
        shift: string | null;
        clock_in: string | null;
        clock_out: string | null;
        reason: string;
        status: 'pending' | 'approved' | 'rejected';
        decision_note: string | null;
    }[];
    forgot: string[];
    reach_days: number;
    on_file: Record<
        string,
        { clock_in: string; clock_out: string | null; shift_id: number | null }
    >;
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
        pick_shift: boolean;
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
    on_file,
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
        date: string;
        shift_id: number | '';
        clock_in: string;
        clock_out: string;
        reason: string;
    } | null>(null);
    const defaultShift = clock.default_shift_id ?? clock.shifts[0]?.id ?? '';
    const openAsk = (date: string, reason = '') => {
        const f = on_file[date];
        setAsk({
            date,
            shift_id: f?.shift_id ?? scheduled[date]?.[0] ?? defaultShift,
            clock_in: f?.clock_in ?? '',
            clock_out: f?.clock_out ?? '',
            reason,
        });
    };
    const filed = ask ? on_file[ask.date] : undefined;
    const unchanged =
        !!ask &&
        !!filed &&
        ask.clock_in === filed.clock_in &&
        ask.clock_out === (filed.clock_out ?? '') &&
        ask.shift_id === filed.shift_id;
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
            <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-5 p-4 md:p-6">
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
                <StaffingTabs />

                <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[20rem_minmax(0,1fr)]">
                    <div className="grid min-w-0 gap-4">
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
                                <p className="text-xl font-semibold">
                                    Belum masuk
                                </p>
                            )}
                            {clock.allowed && clock.enrolled && (
                                <Button
                                    className="mx-auto mt-3 h-14 w-full max-w-xs text-lg"
                                    onClick={() => {
                                        setShiftId(null);
                                        setClocking(open_since ? 'out' : 'in');
                                    }}
                                >
                                    {open_since
                                        ? 'Absen Pulang'
                                        : 'Absen Masuk'}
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
                                    mendaftarkannya, lalu tombol absen muncul di
                                    sini.
                                </p>
                            )}
                            <p className="text-xs text-muted-foreground">
                                Absen memakai akun yang sedang login ({name}).
                                Kamera memeriksa bahwa wajahnya benar milik akun
                                ini.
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
                                    Isi jam pulang yang sebenarnya. Absen masuk
                                    hari ini tetap bisa.
                                </p>
                                {forgot.some((d) => d >= minDate) ? (
                                    <Button
                                        className="h-11 w-fit"
                                        onClick={() =>
                                            openAsk(
                                                forgot.find(
                                                    (d) => d >= minDate,
                                                ) ?? today,
                                            )
                                        }
                                    >
                                        Isi jam pulang
                                    </Button>
                                ) : (
                                    <p className="text-sm font-medium">
                                        Sudah lewat {reach_days} hari. Minta
                                        manager mengoreksinya.
                                    </p>
                                )}
                            </section>
                        )}

                        <section className="grid gap-3 rounded-[14px] border bg-card p-4">
                            <div className="grid gap-1">
                                <h2 className="font-semibold">Koreksi absen</h2>
                                <p className="text-sm text-muted-foreground">
                                    Lupa absen, jam keliru, atau salah shift.
                                    Bisa sampai {reach_days} hari ke belakang.
                                </p>
                            </div>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => openAsk(today)}
                            >
                                Ajukan koreksi
                            </Button>
                            {requests.length > 0 && (
                                <ul className="grid divide-y text-sm">
                                    {requests.map((q) => (
                                        <li
                                            key={q.id}
                                            className="grid gap-1 py-3 first:pt-1 last:pb-0"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="font-medium">
                                                    {dateId(q.work_date)}
                                                </span>
                                                <span
                                                    className={`rounded-full border px-2 py-0.5 text-xs ${q.status === 'approved' ? 'border-success/40 text-success' : q.status === 'rejected' ? 'border-danger/40 text-danger' : 'border-warning/40 text-warning'}`}
                                                >
                                                    {q.status === 'approved'
                                                        ? 'Disetujui'
                                                        : q.status ===
                                                            'rejected'
                                                          ? 'Ditolak'
                                                          : 'Menunggu MOD'}
                                                </span>
                                            </div>
                                            <p className="tabular-nums">
                                                {[
                                                    q.shift,
                                                    q.clock_in &&
                                                        `masuk ${q.clock_in}`,
                                                    q.clock_out &&
                                                        `pulang ${q.clock_out}`,
                                                    q.kind === 'clear_out' &&
                                                        'kosongkan jam pulang',
                                                ]
                                                    .filter(Boolean)
                                                    .join(' · ')}
                                            </p>
                                            <p className="text-muted-foreground">
                                                {q.reason}
                                            </p>
                                            {q.decision_note && (
                                                <p className="text-muted-foreground">
                                                    Catatan MOD:{' '}
                                                    {q.decision_note}
                                                </p>
                                            )}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </section>
                    </div>

                    <div className="grid min-w-0 content-start gap-4">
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

                        <StatGrid className="lg:grid-cols-2 xl:grid-cols-4">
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
                                value={longshiftText(
                                    totals.long_hours,
                                    standard_hours,
                                )}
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
                                    recs.length === 0 &&
                                    plan.length > 0 &&
                                    d < today;

                                return (
                                    <>
                                        {plan.map((p) => (
                                            <span
                                                key={p.name}
                                                className="hidden truncate text-[11px] leading-tight text-muted-foreground sm:block"
                                            >
                                                {p.name}
                                            </span>
                                        ))}
                                        {recs.map((r) => (
                                            <span
                                                key={r.id}
                                                className="contents"
                                            >
                                                <span
                                                    aria-hidden
                                                    className={`mx-auto size-2 rounded-full sm:hidden ${r.clock_out_at ? 'bg-emerald-600' : 'bg-amber-600'}`}
                                                />
                                                <span
                                                    className={`hidden rounded px-1 text-[11px] leading-tight font-medium tabular-nums sm:block ${r.clock_out_at ? 'bg-emerald-600/15 text-success' : 'bg-amber-600/15 text-warning'}`}
                                                >
                                                    {timeId(r.clock_in_at)}–
                                                    {r.clock_out_at
                                                        ? timeId(r.clock_out_at)
                                                        : '…'}
                                                </span>
                                            </span>
                                        ))}
                                        {recs.some(
                                            (r) => (r.late ?? 0) > 0,
                                        ) && (
                                            <span className="hidden text-[11px] leading-tight text-warning sm:block">
                                                Telat
                                            </span>
                                        )}
                                        {recs.some((r) => r.longshift) && (
                                            <span className="hidden text-[11px] leading-tight font-medium text-info sm:block">
                                                Longshift
                                            </span>
                                        )}
                                        {missed && (
                                            <>
                                                <span
                                                    aria-hidden
                                                    className="mx-auto size-2 rounded-full bg-red-600 sm:hidden"
                                                />
                                                <span className="hidden text-[11px] leading-tight text-danger sm:block">
                                                    Tidak hadir
                                                </span>
                                            </>
                                        )}
                                    </>
                                );
                            }}
                        />

                        {picked && (
                            <section className="grid gap-2 rounded-[14px] border bg-card p-4">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <h3 className="font-semibold">
                                        {dateId(picked)}
                                    </h3>
                                    {picked >= minDate && picked <= today && (
                                        <Button
                                            variant="outline"
                                            className="h-11"
                                            onClick={() => openAsk(picked)}
                                        >
                                            Koreksi tanggal ini
                                        </Button>
                                    )}
                                </div>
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
                                                Masuk{' '}
                                                <b>{timeId(r.clock_in_at)}</b> ·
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
                                            {(r.late ?? 0) > 0 &&
                                                r.in_reason && (
                                                    <p className="text-muted-foreground">
                                                        Alasan terlambat:{' '}
                                                        {r.in_reason}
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
                                                            Pulang setelah jam
                                                            akhir shift.
                                                            Longshift{' '}
                                                            {r.claim_hours} jam
                                                            bisa diajukan.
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
                                            {r.longshift?.status ===
                                                'rejected' &&
                                                r.claim_hours >= 1 && (
                                                    <p className="text-xs text-muted-foreground">
                                                        Pengajuan longshift hari
                                                        ini ditolak. Hubungi MOD
                                                        bila jam pulangnya
                                                        berubah.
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
                                <span className="mr-1 inline-block size-2 rounded-full bg-red-600" />
                                Tidak hadir
                            </span>
                            <span>
                                Ketuk tanggal untuk rincian dan koreksi.
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            {clocking && (
                <div className="fixed inset-0 z-50 overflow-y-auto bg-background p-4">
                    <div className="mx-auto max-w-xl">
                        {clocking === 'in' &&
                        shiftId === null &&
                        clock.pick_shift ? (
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
                    title="Koreksi absen"
                    description="Isi jam yang sebenarnya. MOD memeriksa lalu menyetujui."
                >
                    <AttendanceFields
                        value={ask}
                        onChange={setAsk}
                        onDate={(d) => openAsk(d, ask.reason)}
                        shifts={clock.shifts}
                        scheduledIds={scheduled[ask.date] ?? []}
                        min={minDate}
                        max={today}
                        outHint={
                            ask.date === today ||
                            ask.date === open_since?.slice(0, 10)
                                ? 'Kosongkan bila masih bekerja.'
                                : filed?.clock_out
                                  ? 'Hapus isian untuk mengosongkan jam pulang.'
                                  : undefined
                        }
                    />
                    <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground tabular-nums">
                        {filed
                            ? `Tercatat sekarang: masuk ${filed.clock_in}, pulang ${filed.clock_out ?? 'belum'}. Ubah yang keliru saja.`
                            : 'Belum ada absen di tanggal ini. Catatan baru dibuat bila disetujui.'}
                    </p>
                    <Field label="Alasan (wajib)">
                        <TextArea
                            className="text-base"
                            value={ask.reason}
                            maxLength={200}
                            placeholder="mis. lupa absen pulang karena ramai"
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
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={
                                !ask.date ||
                                !ask.shift_id ||
                                !ask.clock_in ||
                                (!ask.clock_out &&
                                    !filed?.clock_out &&
                                    ask.date !== today &&
                                    ask.date !== open_since?.slice(0, 10)) ||
                                unchanged ||
                                ask.reason.trim().length < 5
                            }
                            onClick={() =>
                                router.post(
                                    '/attendance/requests',
                                    {
                                        work_date: ask.date,
                                        work_shift_type_id: ask.shift_id,
                                        clock_in: ask.clock_in,
                                        clock_out: ask.clock_out || null,
                                        clear_out:
                                            !ask.clock_out &&
                                            !!filed?.clock_out,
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
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
