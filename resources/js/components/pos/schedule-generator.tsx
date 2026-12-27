import { router } from '@inertiajs/react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Field } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type StationRule = {
    weekday: number;
    weekend: number;
    middle: number;
    days: number;
};

export type ScheduleRules = {
    middle_type_id: number | null;
    stations: Record<string, StationRule>;
    people: Record<string, number>;
};

type Props = {
    week: string;
    days: string[];
    types: { id: number; name: string; is_active: boolean }[];
    people: { id: number; name: string; default_position: string }[];
    positions: { key: string; label: string }[];
    rules: ScheduleRules;
    onClose: () => void;
};

const COLUMNS: { key: keyof StationRule; label: string }[] = [
    { key: 'weekday', label: 'Weekday' },
    { key: 'weekend', label: 'Weekend' },
    { key: 'middle', label: 'Middle (tgl merah)' },
];

const day = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
    });

/** The rules of the automatic week: how many per shift, how many days each works, which weekdays are public holidays. */
export function ScheduleGenerator({
    week,
    days,
    types,
    people,
    positions,
    rules,
    onClose,
}: Props) {
    const [form, setForm] = useState<ScheduleRules>(rules);
    const [holidays, setHolidays] = useState<string[]>([]);
    const [replace, setReplace] = useState(false);
    const [busy, setBusy] = useState(false);
    const stations = Object.keys(form.stations);
    const staff = people.filter((p) => stations.includes(p.default_position));
    const label = (key: string) =>
        positions.find((p) => p.key === key)?.label ?? key;

    const set = (station: string, key: keyof StationRule, value: string) =>
        setForm({
            ...form,
            stations: {
                ...form.stations,
                [station]: {
                    ...form.stations[station],
                    [key]: Number(value) || 0,
                },
            },
        });

    const submit = () => {
        router.post(
            '/schedule/generate',
            { week, holidays, replace, rules: form },
            {
                preserveScroll: true,
                onStart: () => setBusy(true),
                onFinish: () => setBusy(false),
                onSuccess: onClose,
            },
        );
    };

    return (
        <Modal
            open
            onClose={onClose}
            title="Buat jadwal otomatis"
            className="sm:max-w-2xl"
        >
            <div className="grid gap-4">
                <p className="text-sm text-muted-foreground">
                    Sabtu dan Minggu semua masuk; libur jatuh di hari kerja.
                    Angka di bawah adalah jumlah orang per shift. Hasilnya bisa
                    diubah manual.
                </p>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[28rem] text-sm">
                        <thead>
                            <tr className="text-left text-muted-foreground">
                                <th className="py-1 pr-2 font-medium">
                                    Station
                                </th>
                                {COLUMNS.map((c) => (
                                    <th
                                        key={c.key}
                                        className="px-1 py-1 font-medium"
                                    >
                                        {c.label}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {stations.map((station) => (
                                <tr key={station}>
                                    <th className="py-1 pr-2 text-left font-medium">
                                        {label(station)}
                                    </th>
                                    {COLUMNS.map((c) => (
                                        <td key={c.key} className="px-1 py-1">
                                            <Input
                                                type="number"
                                                inputMode="numeric"
                                                min={0}
                                                max={20}
                                                className="h-11 w-20"
                                                aria-label={`${label(station)} ${c.label}`}
                                                value={
                                                    form.stations[station][
                                                        c.key
                                                    ]
                                                }
                                                onChange={(e) =>
                                                    set(
                                                        station,
                                                        c.key,
                                                        e.target.value,
                                                    )
                                                }
                                            />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <Field label="Shift middle (hanya dipakai saat tanggal merah di hari kerja)">
                    <select
                        className="h-11 w-full rounded-md border border-input bg-card px-3 text-base"
                        value={form.middle_type_id ?? ''}
                        onChange={(e) =>
                            setForm({
                                ...form,
                                middle_type_id: Number(e.target.value) || null,
                            })
                        }
                    >
                        <option value="">Kosong (middle diisi manual)</option>
                        {types
                            .filter((t) => t.is_active)
                            .map((t) => (
                                <option key={t.id} value={t.id}>
                                    {t.name}
                                </option>
                            ))}
                    </select>
                </Field>

                <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium">
                        Tanggal merah minggu ini
                    </legend>
                    <div className="flex flex-wrap gap-2">
                        {days.slice(0, 5).map((d) => (
                            <Button
                                key={d}
                                type="button"
                                className="h-11"
                                variant={
                                    holidays.includes(d) ? 'default' : 'outline'
                                }
                                aria-pressed={holidays.includes(d)}
                                onClick={() =>
                                    setHolidays(
                                        holidays.includes(d)
                                            ? holidays.filter((h) => h !== d)
                                            : [...holidays, d],
                                    )
                                }
                            >
                                {day(d)}
                            </Button>
                        ))}
                    </div>
                </fieldset>

                <fieldset className="grid gap-2">
                    <legend className="text-sm font-medium">
                        Hari masuk per orang (sisanya libur)
                    </legend>
                    <div className="grid gap-2 sm:grid-cols-2">
                        {staff.map((p) => (
                            <label
                                key={p.id}
                                className="flex items-center justify-between gap-2 text-sm"
                            >
                                <span>
                                    {p.name}{' '}
                                    <span className="text-muted-foreground">
                                        ({label(p.default_position)}, libur{' '}
                                        {7 -
                                            (form.people[p.id] ??
                                                form.stations[
                                                    p.default_position
                                                ].days)}
                                        )
                                    </span>
                                </span>
                                <Input
                                    type="number"
                                    inputMode="numeric"
                                    min={2}
                                    max={7}
                                    className="h-11 w-20"
                                    value={
                                        form.people[p.id] ??
                                        form.stations[p.default_position].days
                                    }
                                    onChange={(e) => {
                                        const next = { ...form.people };

                                        next[p.id] = Math.min(
                                            7,
                                            Number(e.target.value) || 2,
                                        );

                                        setForm({ ...form, people: next });
                                    }}
                                />
                            </label>
                        ))}
                    </div>
                </fieldset>

                <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="size-5"
                        checked={replace}
                        onChange={(e) => setReplace(e.target.checked)}
                    />
                    Timpa jadwal yang sudah ada (mulai hari ini)
                </label>

                <Button className="h-12" disabled={busy} onClick={submit}>
                    {busy ? 'Menyusun…' : 'Buat jadwal minggu ini'}
                </Button>
            </div>
        </Modal>
    );
}
