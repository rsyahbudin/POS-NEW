import { useState } from 'react';

/** A quantity that can be typed: tapping + two hundred times is not how a big party orders. */
export function QtyInput({
    value,
    onChange,
    max = 999,
    label,
    className = '',
}: {
    value: number;
    onChange: (qty: number) => void;
    max?: number;
    label: string;
    className?: string;
}) {
    // while typing the box may be empty; it falls back to the last quantity on leaving
    const [draft, setDraft] = useState<string | null>(null);

    return (
        <input
            inputMode="numeric"
            aria-label={label}
            value={draft ?? value}
            onFocus={(e) => e.target.select()}
            onBlur={() => setDraft(null)}
            onChange={(e) => {
                const typed = e.target.value.replace(/\D/g, '');
                const qty = Math.min(max, Number(typed));
                setDraft(qty > 0 ? String(qty) : '');

                if (qty > 0) {
                    onChange(qty);
                }
            }}
            className={`h-11 w-14 rounded-xl border bg-transparent text-center text-base font-bold tabular-nums outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${className}`}
        />
    );
}
