import { ShiftMismatch } from '@/components/pos/face-clock';
import { Field, Select } from '@/components/pos/ui';
import { Input } from '@/components/ui/input';

export type AttendanceValues = {
    date: string;
    shift_id: number | '';
    clock_in: string;
    clock_out: string;
};

/** The four facts of an attendance day. Used by a worker's correction request and by the manager's own correction. */
export function AttendanceFields<T extends AttendanceValues>({
    value,
    onChange,
    onDate,
    shifts,
    scheduledIds,
    min,
    max,
    outHint,
}: {
    value: T;
    onChange: (v: T) => void;
    /** Called instead of `onChange` when the date changes, so the caller can prefill that day's record. */
    onDate?: (date: string) => void;
    shifts: { id: number; name: string; starts_at: string; ends_at: string }[];
    scheduledIds: number[];
    min?: string;
    max?: string;
    outHint?: string;
}) {
    return (
        <>
            <Field label="Tanggal">
                <Input
                    className="h-11"
                    type="date"
                    min={min}
                    max={max}
                    value={value.date}
                    onChange={(e) =>
                        onDate
                            ? onDate(e.target.value)
                            : onChange({ ...value, date: e.target.value })
                    }
                />
            </Field>
            <Field label="Shift">
                <Select
                    value={value.shift_id}
                    onChange={(e) =>
                        onChange({ ...value, shift_id: Number(e.target.value) })
                    }
                >
                    {value.shift_id === '' && (
                        <option value="">Pilih shift</option>
                    )}
                    {shifts.map((s) => (
                        <option key={s.id} value={s.id}>
                            {s.name} · {s.starts_at}–{s.ends_at}
                        </option>
                    ))}
                </Select>
            </Field>
            <ShiftMismatch
                shiftId={value.shift_id}
                scheduledIds={scheduledIds}
                shifts={shifts}
                when="tanggal itu"
            />
            <div className="grid grid-cols-2 gap-3">
                <Field label="Jam masuk">
                    <Input
                        className="h-12 text-base tabular-nums"
                        type="time"
                        value={value.clock_in}
                        onChange={(e) =>
                            onChange({ ...value, clock_in: e.target.value })
                        }
                    />
                </Field>
                <Field label="Jam pulang" hint={outHint}>
                    <Input
                        className="h-12 text-base tabular-nums"
                        type="time"
                        value={value.clock_out}
                        onChange={(e) =>
                            onChange({ ...value, clock_out: e.target.value })
                        }
                    />
                </Field>
            </div>
        </>
    );
}
