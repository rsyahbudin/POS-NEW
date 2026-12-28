import { useLayoutEffect, useRef, useState } from 'react';
import { InfoTip } from '@/components/pos/info-tip';
import { rupiah } from '@/lib/format';

export type Datum = {
    label: string;
    value: number;
    /** More figures of the same point, shown when it is pointed at or tapped. */
    detail?: [string, string][];
};

type Fmt = (n: number) => string;

const compact: Fmt = (n) => {
    const a = Math.abs(n);

    if (a >= 1_000_000_000) {
        return `${+(n / 1_000_000_000).toFixed(1)}M`;
    }

    if (a >= 1_000_000) {
        return `${+(n / 1_000_000).toFixed(1)}jt`;
    }

    if (a >= 1_000) {
        return `${+(n / 1_000).toFixed(0)}rb`;
    }

    return String(n);
};

/** Width of the box the chart sits in, so the SVG is drawn 1:1 and its text keeps a readable size. */
function useWidth(): [React.RefObject<HTMLElement | null>, number] {
    const ref = useRef<HTMLElement | null>(null);
    const [w, setW] = useState(640);

    useLayoutEffect(() => {
        const el = ref.current;

        if (!el) {
            return;
        }

        const measure = () => setW(Math.max(260, Math.round(el.clientWidth)));
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);

        return () => ro.disconnect();
    }, []);

    return [ref, w];
}

function niceMax(max: number): number {
    if (max <= 0) {
        return 1;
    }

    const pow = 10 ** Math.floor(Math.log10(max));
    const n = max / pow;

    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}

function Empty({ title }: { title: string }) {
    return (
        <p
            className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground"
            role="img"
            aria-label={title}
        >
            Belum ada data untuk grafik.
        </p>
    );
}

/** Accessible text alternative: screen readers get the numbers, not the picture. */
function DataTable({
    title,
    rows,
    fmt,
}: {
    title: string;
    rows: Datum[];
    fmt: Fmt;
}) {
    return (
        <table className="sr-only">
            <caption>{title}</caption>
            <tbody>
                {rows.map((r) => (
                    <tr key={r.label}>
                        <th scope="row">{r.label}</th>
                        <td>{fmt(r.value)}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** The point under the pointer, or the one that was tapped and stays until it is tapped again. */
function usePick() {
    const [hover, setHover] = useState<number | null>(null);
    const [pinned, setPinned] = useState<number | null>(null);

    return {
        at: hover ?? pinned,
        clear: () => setHover(null),
        zone: (i: number) => ({
            tabIndex: 0,
            fill: 'transparent',
            className: 'cursor-pointer outline-none',
            onPointerEnter: () => setHover(i),
            onFocus: () => setHover(i),
            onBlur: () => setHover(null),
            onClick: () => setPinned((p) => (p === i ? null : i)),
        }),
    };
}

/** The exact figures of one point, floating over the chart beside it. */
function Tip({
    point,
    fmt,
    left,
}: {
    point: Datum;
    fmt: Fmt;
    /** Position of the point across the chart, 0 to 1. */
    left: number;
}) {
    return (
        <div
            className="pointer-events-none absolute top-0 z-10 w-max max-w-56 rounded-lg bg-foreground px-3 py-2 text-xs text-background shadow-md"
            style={{
                left: `${left * 100}%`,
                transform: `translateX(-${left * 100}%)`,
            }}
            role="status"
        >
            <p className="opacity-70">{point.label}</p>
            <p className="text-sm font-semibold tabular-nums">
                {fmt(point.value)}
            </p>
            {point.detail?.map(([name, value]) => (
                <p key={name} className="flex justify-between gap-4">
                    <span className="opacity-70">{name}</span>
                    <span className="tabular-nums">{value}</span>
                </p>
            ))}
        </div>
    );
}

/** Vertical bars (time buckets: hours, days). */
export function ColumnChart({
    title,
    data,
    fmt = rupiah,
    color = 'var(--color-primary)',
    height = 190,
}: {
    title: string;
    data: Datum[];
    fmt?: Fmt;
    color?: string;
    height?: number;
}) {
    const [ref, W] = useWidth();
    const pick = usePick();

    if (data.length === 0) {
        return <Empty title={title} />;
    }

    const pad = { l: 44, r: 8, t: 10, b: 26 };
    const top = Math.max(...data.map((d) => d.value), 0);
    const max = niceMax(top);
    const innerW = W - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const step = innerW / data.length;
    const bar = Math.min(40, step * 0.7);
    const every = Math.ceil(data.length / Math.max(2, Math.floor(innerW / 44)));

    return (
        <figure ref={ref} className="relative" onPointerLeave={pick.clear}>
            {pick.at !== null && data[pick.at] && (
                <Tip
                    point={data[pick.at]}
                    fmt={fmt}
                    left={(pick.at + 0.5) / data.length}
                />
            )}
            <svg
                viewBox={`0 0 ${W} ${height}`}
                className="w-full"
                role="img"
                aria-label={title}
            >
                {[0, 0.25, 0.5, 0.75, 1].map((f) => {
                    const y = pad.t + innerH * (1 - f);

                    return (
                        <g key={f}>
                            <line
                                x1={pad.l}
                                x2={W - pad.r}
                                y1={y}
                                y2={y}
                                stroke="currentColor"
                                strokeOpacity={0.1}
                                strokeDasharray="3 4"
                            />
                            <text
                                x={pad.l - 6}
                                y={y + 3}
                                textAnchor="end"
                                fontSize={11}
                                fill="currentColor"
                                fillOpacity={0.6}
                            >
                                {compact(max * f)}
                            </text>
                        </g>
                    );
                })}
                {data.map((d, i) => {
                    const h = (Math.max(d.value, 0) / max) * innerH;
                    const x = pad.l + step * i + (step - bar) / 2;

                    const peak = d.value > 0 && d.value === top;

                    return (
                        <g key={d.label}>
                            {/* pale bar with a solid cap; only the best one is lit */}
                            <rect
                                x={x}
                                y={pad.t + innerH - h}
                                width={bar}
                                height={Math.max(h, d.value > 0 ? 1 : 0)}
                                rx={3}
                                fill={color}
                                className={
                                    peak || pick.at === i ? '' : 'opacity-25'
                                }
                            />
                            {d.value > 0 && !peak && (
                                <rect
                                    x={x}
                                    y={pad.t + innerH - h}
                                    width={bar}
                                    height={Math.min(3, h)}
                                    rx={1.5}
                                    fill={color}
                                />
                            )}
                            {i % every === 0 && (
                                <text
                                    x={x + bar / 2}
                                    y={height - 8}
                                    textAnchor="middle"
                                    fontSize={11}
                                    fill="currentColor"
                                    fillOpacity={0.7}
                                >
                                    {d.label.length > 6 &&
                                    /^\d{4}-/.test(d.label)
                                        ? d.label.slice(5)
                                        : d.label}
                                </text>
                            )}
                            <rect
                                x={pad.l + step * i}
                                y={pad.t}
                                width={step}
                                height={innerH}
                                {...pick.zone(i)}
                                aria-label={`${d.label}: ${fmt(d.value)}`}
                            />
                        </g>
                    );
                })}
            </svg>
            <DataTable title={title} rows={data} fmt={fmt} />
        </figure>
    );
}

/** Line with soft area (trends over days). */
export function LineChart({
    title,
    data,
    fmt = rupiah,
    color = 'var(--color-primary)',
    height = 190,
}: {
    title: string;
    data: Datum[];
    fmt?: Fmt;
    color?: string;
    height?: number;
}) {
    const [ref, W] = useWidth();
    const pick = usePick();

    if (data.length === 0) {
        return <Empty title={title} />;
    }

    const pad = { l: 44, r: 12, t: 10, b: 26 };
    const max = niceMax(Math.max(...data.map((d) => d.value), 0));
    const innerW = W - pad.l - pad.r;
    const innerH = height - pad.t - pad.b;
    const x = (i: number) =>
        pad.l +
        (data.length === 1 ? innerW / 2 : (innerW * i) / (data.length - 1));
    const y = (v: number) => pad.t + innerH * (1 - Math.max(v, 0) / max);
    const path = data
        .map(
            (d, i) =>
                `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`,
        )
        .join(' ');
    const area = `${path} L${x(data.length - 1).toFixed(1)},${pad.t + innerH} L${x(0).toFixed(1)},${pad.t + innerH} Z`;
    const every = Math.ceil(data.length / Math.max(2, Math.floor(innerW / 56)));

    return (
        <figure ref={ref} className="relative" onPointerLeave={pick.clear}>
            {pick.at !== null && data[pick.at] && (
                <Tip
                    point={data[pick.at]}
                    fmt={fmt}
                    left={data.length === 1 ? 0.5 : pick.at / (data.length - 1)}
                />
            )}
            <svg
                viewBox={`0 0 ${W} ${height}`}
                className="w-full"
                role="img"
                aria-label={title}
            >
                {[0, 0.5, 1].map((f) => (
                    <g key={f}>
                        <line
                            x1={pad.l}
                            x2={W - pad.r}
                            y1={pad.t + innerH * (1 - f)}
                            y2={pad.t + innerH * (1 - f)}
                            stroke="currentColor"
                            strokeOpacity={0.1}
                            strokeDasharray="3 4"
                        />
                        <text
                            x={pad.l - 6}
                            y={pad.t + innerH * (1 - f) + 3}
                            textAnchor="end"
                            fontSize={11}
                            fill="currentColor"
                            fillOpacity={0.6}
                        >
                            {compact(max * f)}
                        </text>
                    </g>
                ))}
                <path d={area} fill={color} fillOpacity={0.07} />
                <path
                    d={path}
                    fill="none"
                    stroke={color}
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                />
                {data.map((d, i) => (
                    <g key={d.label}>
                        <circle
                            cx={x(i)}
                            cy={y(d.value)}
                            r={i === data.length - 1 || pick.at === i ? 4 : 2.5}
                            fill={
                                i === data.length - 1
                                    ? color
                                    : 'var(--color-card)'
                            }
                            stroke={color}
                            strokeWidth={1.5}
                        />
                        <rect
                            x={x(i) - innerW / data.length / 2}
                            y={pad.t}
                            width={innerW / data.length}
                            height={innerH}
                            {...pick.zone(i)}
                            aria-label={`${d.label}: ${fmt(d.value)}`}
                        />
                        {i % every === 0 && (
                            <text
                                x={x(i)}
                                y={height - 8}
                                textAnchor="middle"
                                fontSize={11}
                                fill="currentColor"
                                fillOpacity={0.7}
                            >
                                {/^\d{4}-\d{2}-\d{2}$/.test(d.label)
                                    ? d.label.slice(5)
                                    : d.label}
                            </text>
                        )}
                    </g>
                ))}
            </svg>
            <DataTable title={title} rows={data} fmt={fmt} />
        </figure>
    );
}

/** Horizontal bars for rankings (top products, per category, per method...). Several series = grouped. */
export function BarList({
    title,
    data,
    fmt = rupiah,
    color = 'var(--color-primary)',
    max: limit = 10,
}: {
    title: string;
    data: Datum[];
    fmt?: Fmt;
    color?: string;
    max?: number;
}) {
    if (data.length === 0) {
        return <Empty title={title} />;
    }

    const rows = data.slice(0, limit);
    const top = Math.max(...rows.map((r) => Math.abs(r.value)), 1);

    return (
        <figure role="img" aria-label={title} className="grid gap-3">
            {rows.map((r) => (
                <div key={r.label} className="grid gap-1">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate" title={r.label}>
                            {r.label}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums">
                            {fmt(r.value)}
                        </span>
                    </div>
                    <span className="h-[3px] overflow-hidden rounded-full bg-muted">
                        <span
                            className="block h-full rounded-full"
                            style={{
                                width: `${Math.max(2, (Math.abs(r.value) / top) * 100)}%`,
                                background: color,
                            }}
                        />
                    </span>
                </div>
            ))}
            {data.length > limit && (
                <figcaption className="text-xs text-muted-foreground">
                    +{data.length - limit} lainnya di tabel
                </figcaption>
            )}
        </figure>
    );
}

/** Two series side by side per category (e.g. pendapatan vs beban, masuk vs keluar). */
export function PairedBars({
    title,
    labels,
    a,
    b,
    fmt = rupiah,
}: {
    title: string;
    labels: string[];
    a: { name: string; values: number[]; color: string };
    b: { name: string; values: number[]; color: string };
    fmt?: Fmt;
}) {
    if (labels.length === 0) {
        return <Empty title={title} />;
    }

    const max = Math.max(...a.values, ...b.values, 1);

    return (
        <figure role="img" aria-label={title} className="grid gap-3">
            <div className="flex gap-4 text-xs">
                {[a, b].map((s) => (
                    <span key={s.name} className="flex items-center gap-1">
                        <span
                            className="size-2.5 rounded-sm"
                            style={{ background: s.color }}
                        />
                        {s.name}
                    </span>
                ))}
            </div>
            {labels.map((l, i) => (
                <div key={l} className="grid gap-1">
                    <span className="text-sm">{l}</span>
                    {[a, b].map((s) => (
                        <div
                            key={s.name}
                            className="grid grid-cols-[1fr_auto] items-center gap-2"
                        >
                            <span className="h-2 overflow-hidden rounded-full bg-muted">
                                <span
                                    className="block h-full rounded-full"
                                    style={{
                                        width: `${Math.max(1, (s.values[i] / max) * 100)}%`,
                                        background: s.color,
                                    }}
                                />
                            </span>
                            <span className="text-xs tabular-nums">
                                {fmt(s.values[i])}
                            </span>
                        </div>
                    ))}
                </div>
            ))}
        </figure>
    );
}

export function ChartCard({
    title,
    children,
    hint,
}: {
    title: string;
    children: React.ReactNode;
    hint?: string;
}) {
    return (
        <section className="min-w-0 rounded-[14px] border bg-card p-4 shadow-xs sm:p-5">
            <div className="flex items-center gap-1.5">
                <h2 className="text-sm font-medium">{title}</h2>
                {hint && <InfoTip label={`Info ${title}`}>{hint}</InfoTip>}
            </div>
            <div className="mt-4 text-foreground">{children}</div>
        </section>
    );
}
