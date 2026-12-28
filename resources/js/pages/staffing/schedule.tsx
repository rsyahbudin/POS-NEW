import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    ChevronLeft,
    ChevronRight,
    Copy,
    Plus,
    Settings2,
    Wand2,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { FormFooter } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import { ScheduleGenerator } from '@/components/pos/schedule-generator';
import type { ScheduleRules } from '@/components/pos/schedule-generator';
import { Field, PageHeader } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { StaffingTabs } from '@/components/pos/section-tabs';

type ShiftType = {
    id: number;
    name: string;
    code: string | null;
    starts_at: string;
    ends_at: string;
    is_active: boolean;
    in_auto: boolean;
    hours: number;
};
type Entry = { type_id: number; positions: string[] };
type Person = {
    id: number;
    name: string;
    title: string | null;
    default_position: string;
    allowed_positions: string[];
    hours: number;
    shifts: Record<string, Entry[]>;
};
type Props = {
    week: string;
    days: string[];
    types: ShiftType[];
    people: Person[];
    coverage: Record<string, Record<string, number>>;
    positions: { key: string; label: string }[];
    standard_hours: number;
    me: number | null;
    can: { manage: boolean; approve: boolean; generate: boolean };
    rules: ScheduleRules | null;
    max_per_day: number;
};

const TONES = [
    'border-info/40 text-info',
    'border-warning/40 text-warning',
    'border-info/40 text-info',
    'border-success/40 text-success',
    'border-danger/40 text-danger',
];
const tone = (id: number) => TONES[id % TONES.length];
const shiftWeek = (w: string, by: number) => {
    const d = new Date(`${w}T00:00:00`);
    d.setDate(d.getDate() + by * 7);

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dayLabel = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    });
const rangeLabel = (days: string[]) =>
    `${dayLabel(days[0])} – ${dayLabel(days[6])}`;

export default function Schedule({
    week,
    days,
    types,
    people,
    coverage,
    positions,
    me,
    can,
    max_per_day,
    rules,
}: Props) {
    const [generating, setGenerating] = useState(false);
    const errors = usePage().props.errors as Record<string, string>;
    const active = types.filter((t) => t.is_active);
    const byId = Object.fromEntries(types.map((t) => [t.id, t]));
    const label = Object.fromEntries(positions.map((p) => [p.key, p.label]));
    const [cell, setCell] = useState<{
        person: Person;
        date: string;
        entries: Entry[];
    } | null>(null);
    const [typeForm, setTypeForm] = useState<{
        id?: number;
        name: string;
        code: string;
        starts_at: string;
        ends_at: string;
        is_active: boolean;
        in_auto: boolean;
    } | null>(null);
    const [manageTypes, setManageTypes] = useState(false);
    // Quick filling: pick a shift (or "Libur"), then tap days. null = off, tapping a day opens the editor instead.
    const [brush, setBrush] = useState<{
        type: number | 'off';
        position: string | null;
    } | null>(null);
    const [saving, setSaving] = useState(false);
    const paint = (
        person: Person,
        dates: string[],
        mode: 'toggle' | 'add' | 'clear',
    ) => {
        if (!brush || saving) {
            return;
        }
        router.post(
            '/schedule/paint',
            {
                user_id: person.id,
                dates,
                mode,
                type_id: brush.type === 'off' ? undefined : brush.type,
                position: brush.position ?? undefined,
            },
            {
                preserveScroll: true,
                preserveState: true,
                onStart: () => setSaving(true),
                onFinish: () => setSaving(false),
            },
        );
    };
    const go = (w: string) =>
        router.get('/schedule', { week: w }, { preserveState: true });
    const mine = people.find((p) => p.id === me);
    // One block per station (Kasir, Waiter, Dapur / Bar, MOD); a person sits in the block of their own station only.
    const groups = [...positions.map((p) => p.key), 'none']
        .map((key) => ({
            key,
            title: key === 'none' ? 'Lainnya' : (label[key] ?? key),
            people: people.filter((p) => p.default_position === key),
        }))
        .filter((g) => g.people.length > 0);
    const firstError = Object.values(errors ?? {})[0];

    // Shifts may overlap on purpose (09:00-18:00 and 14:00-23:00): a person on both works 09:00-23:00, overlap counted once.
    const minutesOf = (t: string) =>
        Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    const cellHours = (() => {
        if (!cell) {
            return 0;
        }
        const spans = cell.entries
            .map((e) => byId[e.type_id])
            .filter(Boolean)
            .map((t) => {
                const from = minutesOf(t.starts_at);
                const to = minutesOf(t.ends_at);

                return [from, to <= from ? to + 1440 : to];
            })
            .sort((x, y) => x[0] - y[0]);
        let total = 0;
        let end = -1;
        for (const [from, to] of spans) {
            if (from >= end) {
                total += to - from;
                end = to;
            } else if (to > end) {
                total += to - end;
                end = to;
            }
        }

        return Math.round((total / 60) * 10) / 10;
    })();
    const toggleType = (id: number) => {
        if (!cell) {
            return;
        }
        const on = cell.entries.some((e) => e.type_id === id);
        const dp = cell.person.default_position;
        setCell({
            ...cell,
            entries: on
                ? cell.entries.filter((e) => e.type_id !== id)
                : [
                      ...cell.entries,
                      { type_id: id, positions: dp === 'none' ? [] : [dp] },
                  ],
        });
    };
    const togglePosition = (id: number, pos: string) => {
        if (!cell) {
            return;
        }
        setCell({
            ...cell,
            entries: cell.entries.map((e) =>
                e.type_id === id
                    ? {
                          ...e,
                          positions: e.positions.includes(pos)
                              ? e.positions.filter((x) => x !== pos)
                              : [...e.positions, pos],
                      }
                    : e,
            ),
        });
    };
    // Only what is beyond the person's own station is written in the cell (the MOD covering Kasir).
    const extraText = (p: Person, e: Entry) => {
        const extra = e.positions.filter((x) => x !== p.default_position);

        return extra.length
            ? `+ ${extra.map((x) => label[x] ?? x).join(' + ')}`
            : '';
    };
    const posText = (e: Entry) =>
        e.positions.map((p) => label[p] ?? p).join(' + ');

    return (
        <>
            <Head title="Jadwal Kerja" />
            <div className="mx-auto grid w-full max-w-[1400px] grid-cols-1 gap-5 p-4 md:p-6">
                <PageHeader
                    title="Jadwal kerja"
                    subtitle={
                        can.manage
                            ? `Isi cepat: pilih shift lalu ketuk hari. Satu orang boleh sampai ${max_per_day} shift sehari.`
                            : 'Jadwal kerja minggu ini.'
                    }
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/schedule/export?scope=team&week=${week}&format=pdf`}
                                >
                                    Unduh PDF minggu ini
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/schedule/export?scope=mine&month=${week.slice(0, 7)}&format=pdf`}
                                >
                                    Jadwal saya (PDF)
                                </a>
                            </Button>
                            {(can.manage || can.approve) && (
                                <Button
                                    asChild
                                    variant="outline"
                                    className="h-11"
                                >
                                    <Link href="/longshift">Persetujuan</Link>
                                </Button>
                            )}
                            {can.manage && (
                                <>
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() => setManageTypes(true)}
                                    >
                                        <Settings2 /> Pola shift
                                    </Button>
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() =>
                                            confirm(
                                                'Salin jadwal minggu sebelumnya ke minggu ini? Yang sudah terisi tidak diubah.',
                                            ) &&
                                            router.post(
                                                '/schedule/copy',
                                                { week },
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        <Copy /> Salin minggu lalu
                                    </Button>
                                    {can.generate && rules && (
                                        <Button
                                            className="h-11"
                                            onClick={() => setGenerating(true)}
                                        >
                                            <Wand2 /> Buat otomatis
                                        </Button>
                                    )}
                                </>
                            )}
                        </>
                    }
                />
                <StaffingTabs />
                {firstError && (
                    <p role="alert" className="text-sm text-destructive">
                        {firstError}
                    </p>
                )}

                <div className="flex flex-wrap items-center gap-2 max-sm:justify-between">
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="Minggu sebelumnya"
                        onClick={() => go(shiftWeek(week, -1))}
                    >
                        <ChevronLeft />
                    </Button>
                    <h2 className="min-w-0 flex-1 text-center sm:min-w-56 sm:flex-none font-semibold">
                        {rangeLabel(days)}
                    </h2>
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="Minggu berikutnya"
                        onClick={() => go(shiftWeek(week, 1))}
                    >
                        <ChevronRight />
                    </Button>
                    <Button
                        variant="ghost"
                        className="h-11 max-sm:w-full"
                        onClick={() => router.get('/schedule')}
                    >
                        Minggu ini
                    </Button>
                </div>

                {active.length > 0 && !can.manage && (
                    <div className="flex flex-wrap gap-2 text-xs">
                        {active.map((t) => (
                            <span
                                key={t.id}
                                className={`rounded-full border px-2 py-0.5 ${tone(t.id)}`}
                            >
                                {t.code && <b>{t.code} · </b>}
                                {t.name} {t.starts_at}–{t.ends_at}
                            </span>
                        ))}
                    </div>
                )}

                {active.length > 0 && can.manage && (
                    <section className="grid gap-3 rounded-[14px] border bg-card p-3">
                        <div className="flex items-baseline justify-between gap-2">
                            <h2 className="font-semibold">Isi cepat</h2>
                            {brush && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-9"
                                    onClick={() => setBrush(null)}
                                >
                                    Selesai
                                </Button>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {brush
                                ? brush.type === 'off'
                                    ? 'Ketuk kotak untuk mengosongkan harinya (libur).'
                                    : 'Ketuk kotak untuk memasang shift ini. Ketuk lagi untuk melepas. Tombol Sen–Jum dan Semua di bawah nama mengisi satu baris sekaligus.'
                                : 'Pilih shift di bawah, lalu ketuk kotak di jadwal. Atau ketuk kotak tanpa memilih untuk mengatur satu hari secara rinci.'}
                        </p>
                        <div className="flex flex-wrap gap-2">
                            {active.map((t) => (
                                <Button
                                    key={t.id}
                                    type="button"
                                    variant="outline"
                                    aria-pressed={brush?.type === t.id}
                                    className={`h-auto min-h-11 flex-col items-start gap-0 px-3 py-1.5 text-left ${tone(t.id)} ${brush?.type === t.id ? 'ring-2 ring-primary' : ''}`}
                                    onClick={() =>
                                        setBrush(
                                            brush?.type === t.id
                                                ? null
                                                : {
                                                      type: t.id,
                                                      position:
                                                          brush?.position ??
                                                          null,
                                                  },
                                        )
                                    }
                                >
                                    <span className="font-medium">
                                        {t.code && `${t.code} · `}
                                        {t.name}
                                    </span>
                                    <span className="text-xs opacity-80">
                                        {t.starts_at}–{t.ends_at}
                                    </span>
                                </Button>
                            ))}
                            <Button
                                type="button"
                                variant="outline"
                                aria-pressed={brush?.type === 'off'}
                                className={`h-auto min-h-11 px-3 ${brush?.type === 'off' ? 'ring-2 ring-primary' : ''}`}
                                onClick={() =>
                                    setBrush(
                                        brush?.type === 'off'
                                            ? null
                                            : { type: 'off', position: null },
                                    )
                                }
                            >
                                Libur
                            </Button>
                        </div>
                    </section>
                )}

                {active.length === 0 && (
                    <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                        {can.manage
                            ? 'Buat pola shift dulu (mis. Shift 09:00–18:00, 9 jam) lewat tombol "Pola shift".'
                            : 'MOD belum membuat pola shift.'}
                    </p>
                )}

                {mine && mine.shifts && Object.keys(mine.shifts).length > 0 && (
                    <section className="rounded-[14px] border bg-card p-4">
                        <h2 className="mb-2 font-semibold">Jadwal saya</h2>
                        <ul className="grid gap-1 text-sm">
                            {days.map((d) => (
                                <li
                                    key={d}
                                    className="flex justify-between gap-3 border-t py-1 first:border-t-0"
                                >
                                    <span>{dayLabel(d)}</span>
                                    <span className="text-right">
                                        {(mine.shifts[d] ?? []).length === 0 ? (
                                            <span className="text-muted-foreground">
                                                Libur
                                            </span>
                                        ) : (
                                            (mine.shifts[d] ?? [])
                                                .map(
                                                    (e) =>
                                                        `${byId[e.type_id]?.name} ${byId[e.type_id]?.starts_at}–${byId[e.type_id]?.ends_at}${posText(e) ? ` (${posText(e)})` : ''}`,
                                                )
                                                .join(', ')
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <div className="overflow-x-auto rounded-[14px] border bg-card">
                    <table className="w-full min-w-[900px] border-collapse text-sm">
                        <thead>
                            <tr className="border-b text-left">
                                <th className="sticky left-0 z-10 bg-card p-3 font-medium">
                                    Karyawan
                                </th>
                                {days.map((d) => (
                                    <th
                                        key={d}
                                        className="p-3 align-top font-medium"
                                    >
                                        {dayLabel(d)}
                                    </th>
                                ))}
                                <th className="p-3 text-right font-medium">
                                    Jam
                                </th>
                            </tr>
                        </thead>
                        <tbody>
                            {groups.map((g) => (
                                <Fragment key={g.key}>
                                    <tr className="border-b bg-muted/50">
                                        <td className="sticky left-0 z-10 bg-muted p-2 pl-3 text-xs font-bold tracking-wide uppercase">
                                            {g.title}
                                            <span className="ml-1.5 font-normal text-muted-foreground normal-case">
                                                {g.people.length} orang
                                            </span>
                                        </td>
                                        {days.map((d) => {
                                            const n = coverage[d]?.[g.key] ?? 0;

                                            return (
                                                <td
                                                    key={d}
                                                    className={`px-3 py-2 text-xs ${coverage[d] && g.key !== 'none' && n === 0 ? 'font-medium text-danger' : 'text-muted-foreground'}`}
                                                >
                                                    {coverage[d] &&
                                                    g.key !== 'none'
                                                        ? n === 0
                                                            ? 'Kosong'
                                                            : `${n} bertugas`
                                                        : ''}
                                                </td>
                                            );
                                        })}
                                        <td />
                                    </tr>
                                    {g.people.map((p) => (
                                        <tr
                                            key={p.id}
                                            className={`border-b last:border-b-0 ${p.id === me ? 'bg-accent/40' : ''}`}
                                        >
                                            <td className="sticky left-0 z-10 bg-card p-3 font-medium">
                                                {p.name}
                                                {can.manage && brush && (
                                                    <span className="mt-1 flex flex-wrap gap-1">
                                                        {brush.type ===
                                                        'off' ? (
                                                            <Button
                                                                type="button"
                                                                size="sm"
                                                                variant="outline"
                                                                className="h-8 px-2 text-xs"
                                                                disabled={
                                                                    saving
                                                                }
                                                                onClick={() =>
                                                                    paint(
                                                                        p,
                                                                        days,
                                                                        'clear',
                                                                    )
                                                                }
                                                            >
                                                                Kosongkan
                                                            </Button>
                                                        ) : (
                                                            <>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="outline"
                                                                    className="h-8 px-2 text-xs"
                                                                    disabled={
                                                                        saving
                                                                    }
                                                                    onClick={() =>
                                                                        paint(
                                                                            p,
                                                                            days.slice(
                                                                                0,
                                                                                5,
                                                                            ),
                                                                            'add',
                                                                        )
                                                                    }
                                                                >
                                                                    Sen–Jum
                                                                </Button>
                                                                <Button
                                                                    type="button"
                                                                    size="sm"
                                                                    variant="outline"
                                                                    className="h-8 px-2 text-xs"
                                                                    disabled={
                                                                        saving
                                                                    }
                                                                    onClick={() =>
                                                                        paint(
                                                                            p,
                                                                            days,
                                                                            'add',
                                                                        )
                                                                    }
                                                                >
                                                                    Semua
                                                                </Button>
                                                            </>
                                                        )}
                                                    </span>
                                                )}
                                            </td>
                                            {days.map((d) => {
                                                const entries =
                                                    p.shifts[d] ?? [];

                                                return (
                                                    <td
                                                        key={d}
                                                        className="p-1.5 align-top"
                                                    >
                                                        <button
                                                            type="button"
                                                            disabled={
                                                                !can.manage ||
                                                                active.length ===
                                                                    0
                                                            }
                                                            onClick={() =>
                                                                brush
                                                                    ? paint(
                                                                          p,
                                                                          [d],
                                                                          brush.type ===
                                                                              'off'
                                                                              ? 'clear'
                                                                              : 'toggle',
                                                                      )
                                                                    : setCell({
                                                                          person: p,
                                                                          date: d,
                                                                          entries,
                                                                      })
                                                            }
                                                            aria-label={`${p.name}, ${dayLabel(d)}`}
                                                            className="grid min-h-12 w-full content-start gap-1 rounded-lg p-1 text-left enabled:hover:bg-accent disabled:cursor-default"
                                                        >
                                                            {entries.length ===
                                                            0 ? (
                                                                <span className="px-1 text-xs text-muted-foreground">
                                                                    {can.manage
                                                                        ? '+'
                                                                        : '–'}
                                                                </span>
                                                            ) : (
                                                                entries.map(
                                                                    (e) => (
                                                                        <span
                                                                            key={
                                                                                e.type_id
                                                                            }
                                                                            title={`${byId[e.type_id]?.name} ${byId[e.type_id]?.starts_at}–${byId[e.type_id]?.ends_at}`}
                                                                            className={`rounded-md border px-1.5 py-0.5 text-xs ${tone(e.type_id)}`}
                                                                        >
                                                                            {byId[
                                                                                e
                                                                                    .type_id
                                                                            ]
                                                                                ?.code ? (
                                                                                <b className="block text-center text-sm">
                                                                                    {
                                                                                        byId[
                                                                                            e
                                                                                                .type_id
                                                                                        ]
                                                                                            ?.code
                                                                                    }
                                                                                </b>
                                                                            ) : (
                                                                                <>
                                                                                    {
                                                                                        byId[
                                                                                            e
                                                                                                .type_id
                                                                                        ]
                                                                                            ?.name
                                                                                    }{' '}
                                                                                    <span className="opacity-70">
                                                                                        {
                                                                                            byId[
                                                                                                e
                                                                                                    .type_id
                                                                                            ]
                                                                                                ?.starts_at
                                                                                        }
                                                                                    </span>
                                                                                </>
                                                                            )}
                                                                            {extraText(
                                                                                p,
                                                                                e,
                                                                            ) && (
                                                                                <span className="block opacity-80">
                                                                                    {extraText(
                                                                                        p,
                                                                                        e,
                                                                                    )}
                                                                                </span>
                                                                            )}
                                                                        </span>
                                                                    ),
                                                                )
                                                            )}
                                                        </button>
                                                    </td>
                                                );
                                            })}
                                            <td className="p-3 text-right tabular-nums">
                                                {p.hours}
                                            </td>
                                        </tr>
                                    ))}
                                </Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>

            {cell && (
                <Modal
                    open
                    onClose={() => setCell(null)}
                    title={`${cell.person.name} · ${dayLabel(cell.date)}`}
                >
                    <p className="text-sm text-muted-foreground">
                        Pilih shift (maksimal {max_per_day}).
                        {cell.person.allowed_positions.length > 1
                            ? ' MOD boleh merangkap station lain bila ada yang kosong.'
                            : ` Station: ${label[cell.person.default_position] ?? 'sesuai jabatan'}.`}{' '}
                        Kosongkan semua untuk libur.
                    </p>
                    <div className="grid gap-2">
                        {active.map((t) => {
                            const entry = cell.entries.find(
                                (e) => e.type_id === t.id,
                            );
                            const full =
                                !entry && cell.entries.length >= max_per_day;

                            return (
                                <div
                                    key={t.id}
                                    className={`grid gap-2 rounded-xl border p-3 ${entry ? tone(t.id) : ''} ${full ? 'opacity-50' : ''}`}
                                >
                                    <label className="flex min-h-10 items-center gap-3">
                                        <input
                                            type="checkbox"
                                            checked={!!entry}
                                            disabled={full}
                                            onChange={() => toggleType(t.id)}
                                        />
                                        <span className="font-medium">
                                            {t.name}
                                        </span>
                                        <span className="ml-auto text-sm tabular-nums">
                                            {t.starts_at}–{t.ends_at} ·{' '}
                                            {t.hours} jam
                                        </span>
                                    </label>
                                    {entry &&
                                        cell.person.allowed_positions.length >
                                            1 && (
                                            <div className="flex flex-wrap gap-2">
                                                {positions
                                                    .filter((p) =>
                                                        cell.person.allowed_positions.includes(
                                                            p.key,
                                                        ),
                                                    )
                                                    .map((p) => (
                                                        <Button
                                                            key={p.key}
                                                            type="button"
                                                            size="sm"
                                                            className="h-10"
                                                            aria-pressed={entry.positions.includes(
                                                                p.key,
                                                            )}
                                                            variant={
                                                                entry.positions.includes(
                                                                    p.key,
                                                                )
                                                                    ? 'default'
                                                                    : 'outline'
                                                            }
                                                            onClick={() =>
                                                                togglePosition(
                                                                    t.id,
                                                                    p.key,
                                                                )
                                                            }
                                                        >
                                                            {p.label}
                                                        </Button>
                                                    ))}
                                            </div>
                                        )}
                                </div>
                            );
                        })}
                    </div>
                    <p className="text-sm text-muted-foreground">
                        Total {cellHours} jam
                        {cell.entries.length > 1 &&
                            ' (dua shift atau lebih dalam sehari itu biasa, bukan longshift)'}
                        .
                    </p>
                    <FormFooter>
                        <Button
                            className="h-12"
                            onClick={() =>
                                router.post(
                                    '/schedule/day',
                                    {
                                        user_id: cell.person.id,
                                        date: cell.date,
                                        entries: cell.entries,
                                    },
                                    {
                                        preserveScroll: true,
                                        onSuccess: () => setCell(null),
                                    },
                                )
                            }
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {generating && rules && (
                <ScheduleGenerator
                    week={week}
                    days={days}
                    types={types}
                    people={people}
                    positions={positions}
                    rules={rules}
                    onClose={() => setGenerating(false)}
                />
            )}
            {manageTypes && (
                <Modal
                    open
                    onClose={() => setManageTypes(false)}
                    title="Pola shift"
                >
                    <div className="grid gap-2">
                        {types.map((t) => (
                            <div
                                key={t.id}
                                className="flex items-center justify-between gap-3 rounded-xl border p-3"
                            >
                                <p
                                    className={
                                        t.is_active
                                            ? ''
                                            : 'text-muted-foreground'
                                    }
                                >
                                    <span className="font-medium">
                                        {t.code && `${t.code} · `}
                                        {t.name}
                                    </span>{' '}
                                    · {t.starts_at}–{t.ends_at} · {t.hours} jam
                                    {!t.is_active && ' · nonaktif'}
                                    {!t.in_auto && ' · diisi manual'}
                                </p>
                                <Button
                                    variant="ghost"
                                    className="h-11"
                                    onClick={() =>
                                        setTypeForm({
                                            id: t.id,
                                            name: t.name,
                                            code: t.code ?? '',
                                            starts_at: t.starts_at,
                                            ends_at: t.ends_at,
                                            is_active: t.is_active,
                                            in_auto: t.in_auto,
                                        })
                                    }
                                >
                                    Ubah
                                </Button>
                            </div>
                        ))}
                        <Button
                            variant="outline"
                            className="h-11"
                            onClick={() =>
                                setTypeForm({
                                    name: '',
                                    code: '',
                                    starts_at: '09:00',
                                    ends_at: '18:00',
                                    is_active: true,
                                    in_auto: true,
                                })
                            }
                        >
                            <Plus /> Pola shift baru
                        </Button>
                    </div>
                </Modal>
            )}

            {typeForm && (
                <Modal
                    open
                    onClose={() => setTypeForm(null)}
                    title={typeForm.id ? 'Ubah pola shift' : 'Pola shift baru'}
                >
                    <Field label="Nama">
                        <Input
                            className="h-11"
                            value={typeForm.name}
                            placeholder="mis. Shift 1"
                            onChange={(e) =>
                                setTypeForm({
                                    ...typeForm,
                                    name: e.target.value,
                                })
                            }
                        />
                    </Field>
                    <Field
                        label="Kode"
                        hint="Opsional, maks 5 huruf. Tampil di kotak jadwal, mis. 1 atau M."
                    >
                        <Input
                            className="h-11"
                            value={typeForm.code}
                            maxLength={5}
                            autoCapitalize="characters"
                            onChange={(e) =>
                                setTypeForm({
                                    ...typeForm,
                                    code: e.target.value,
                                })
                            }
                        />
                    </Field>
                    {errors.code && (
                        <p role="alert" className="text-sm text-destructive">
                            {errors.code}
                        </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                        <Field label="Mulai">
                            <Input
                                className="h-11"
                                type="time"
                                value={typeForm.starts_at}
                                onChange={(e) =>
                                    setTypeForm({
                                        ...typeForm,
                                        starts_at: e.target.value,
                                    })
                                }
                            />
                        </Field>
                        <Field
                            label="Selesai"
                            hint="Lebih awal dari jam mulai = lewat tengah malam."
                        >
                            <Input
                                className="h-11"
                                type="time"
                                value={typeForm.ends_at}
                                onChange={(e) =>
                                    setTypeForm({
                                        ...typeForm,
                                        ends_at: e.target.value,
                                    })
                                }
                            />
                        </Field>
                    </div>
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                        <input
                            type="checkbox"
                            className="size-4"
                            checked={typeForm.in_auto}
                            onChange={(e) =>
                                setTypeForm({
                                    ...typeForm,
                                    in_auto: e.target.checked,
                                })
                            }
                        />
                        Ikut jadwal otomatis (matikan untuk shift khusus, mis.
                        GA)
                    </label>
                    {typeForm.id && (
                        <label className="flex items-center gap-2 text-sm">
                            <input
                                type="checkbox"
                                checked={typeForm.is_active}
                                onChange={(e) =>
                                    setTypeForm({
                                        ...typeForm,
                                        is_active: e.target.checked,
                                    })
                                }
                            />
                            Aktif (bisa dipilih untuk jadwal baru)
                        </label>
                    )}
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={!typeForm.name.trim()}
                            onClick={() => {
                                const o = {
                                    preserveScroll: true,
                                    onSuccess: () => setTypeForm(null),
                                };
                                if (typeForm.id) {
                                    router.put(
                                        `/schedule/types/${typeForm.id}`,
                                        typeForm,
                                        o,
                                    );
                                } else {
                                    router.post('/schedule/types', typeForm, o);
                                }
                            }}
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
