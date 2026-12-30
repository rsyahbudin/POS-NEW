import {
    ArrowDown,
    ArrowUp,
    ArrowUpDown,
    Check,
    ChevronDown,
    Plus,
    Search,
    Ellipsis,
} from 'lucide-react';
import {
    Children,
    Fragment,
    isValidElement,
    useEffect,
    useId,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { createPortal } from 'react-dom';
import type {
    ComponentProps,
    ComponentType,
    KeyboardEvent,
    MouseEvent,
    ReactNode,
} from 'react';
import { InfoTip } from '@/components/pos/info-tip';
import { Label } from '@/components/ui/label';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/** Native select styled like the inputs: reliable on tablets, 44px touch target, with our own chevron. */
export function Select({
    className,
    children,
    ...props
}: ComponentProps<'select'>) {
    return (
        <div className="relative w-full">
            <select
                {...props}
                className={cn(
                    'h-11 w-full appearance-none rounded-xl border border-input bg-card pr-9 pl-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50',
                    className,
                )}
            >
                {children}
            </select>
            <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
        </div>
    );
}

export type ComboOption = {
    value: number | string;
    label: string;
    hint?: string;
};

/**
 * Pick one option from a long list by typing (words in any order) or with the arrow keys. The list opens under
 * the field and is drawn into the surrounding dialog (or the page), so tables and dialogs never clip it.
 */
export function Combobox({
    options,
    value,
    onChange,
    placeholder = 'Cari…',
    emptyText = 'Tidak ada yang cocok.',
    disabled,
    className,
    onCreate,
    createLabel = 'Buat baru',
    'aria-label': ariaLabel,
}: {
    options: ComboOption[];
    value: number | string | '';
    onChange: (value: number | string | '') => void;
    placeholder?: string;
    emptyText?: string;
    disabled?: boolean;
    className?: string;
    /** When given, the list ends with an entry that creates something new from what was typed. */
    onCreate?: (query: string) => void;
    createLabel?: string;
    'aria-label'?: string;
}) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const listRef = useRef<HTMLUListElement>(null);
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [active, setActive] = useState(0);
    const [box, setBox] = useState<{
        top: number;
        left: number;
        width: number;
        fixed: boolean;
        host: HTMLElement;
    } | null>(null);
    const selected = options.find((o) => o.value === value);
    const LIMIT = 80;

    const shown = useMemo(() => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        const all = words.length
            ? options.filter((o) => {
                  const text = `${o.label} ${o.hint ?? ''}`.toLowerCase();

                  return words.every((w) => text.includes(w));
              })
            : options;

        return all;
    }, [options, query]);

    // place the list under the field; inside a dialog it is positioned against the dialog itself
    useLayoutEffect(() => {
        if (!open || !input.current) {
            return;
        }

        const place = () => {
            const el = input.current;

            if (!el) {
                return;
            }

            const r = el.getBoundingClientRect();
            const dialog = el.closest<HTMLElement>('[role="dialog"]');
            const host = dialog ?? document.body;

            if (!dialog) {
                setBox({
                    top: r.bottom + 4,
                    left: r.left,
                    width: r.width,
                    fixed: true,
                    host,
                });

                return;
            }

            const d = dialog.getBoundingClientRect();
            setBox({
                top: r.bottom - d.top + dialog.scrollTop + 4,
                left: r.left - d.left + dialog.scrollLeft,
                width: r.width,
                fixed: false,
                host,
            });
        };
        place();
        window.addEventListener('resize', place);
        window.addEventListener('scroll', place, true);

        return () => {
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
        };
    }, [open, query]);

    useEffect(() => {
        listRef.current
            ?.querySelector<HTMLElement>('[data-active="true"]')
            ?.scrollIntoView({ block: 'nearest' });
    }, [active, open, shown]);

    const close = () => {
        setOpen(false);
        setQuery('');
    };
    const pick = (o: ComboOption) => {
        onChange(o.value);
        close();
        input.current?.blur();
    };

    return (
        <div className={cn('relative w-full', className)}>
            <input
                ref={input}
                role="combobox"
                aria-label={ariaLabel}
                aria-expanded={open}
                aria-controls={`${id}-list`}
                aria-autocomplete="list"
                autoComplete="off"
                disabled={disabled}
                placeholder={selected ? undefined : placeholder}
                value={open ? query : (selected?.label ?? '')}
                onFocus={(e) => {
                    setOpen(true);
                    setActive(0);
                    e.target.select();
                }}
                onBlur={close}
                onChange={(e) => {
                    setQuery(e.target.value);
                    setOpen(true);
                    setActive(0);
                }}
                onKeyDown={(e) => {
                    if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setOpen(true);
                        setActive((a) =>
                            Math.min(a + 1, Math.min(shown.length, LIMIT) - 1),
                        );
                    } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setActive((a) => Math.max(a - 1, 0));
                    } else if (e.key === 'Enter' && open) {
                        e.preventDefault();

                        if (shown[active]) {
                            pick(shown[active]);
                        }
                    } else if (e.key === 'Escape' && open) {
                        e.stopPropagation();
                        close();
                    }
                }}
                className="h-11 w-full rounded-lg border border-input bg-card pr-9 pl-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 sm:text-sm"
            />
            <ChevronDown
                aria-hidden
                className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            {open &&
                box &&
                createPortal(
                    <ul
                        ref={listRef}
                        id={`${id}-list`}
                        role="listbox"
                        style={{
                            position: box.fixed ? 'fixed' : 'absolute',
                            top: box.top,
                            left: box.left,
                            width: Math.max(box.width, 220),
                        }}
                        className="z-[100] max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md"
                    >
                        {shown.slice(0, LIMIT).map((o, i) => (
                            <li
                                key={o.value}
                                role="option"
                                aria-selected={o.value === value}
                                data-active={i === active}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    pick(o);
                                }}
                                onMouseEnter={() => setActive(i)}
                                className={cn(
                                    'flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-2',
                                    i === active &&
                                        'bg-accent text-accent-foreground',
                                )}
                            >
                                <span className="min-w-0 truncate">
                                    {o.label}
                                    {o.hint && (
                                        <span className="ml-1.5 text-xs text-muted-foreground">
                                            {o.hint}
                                        </span>
                                    )}
                                </span>
                                {o.value === value && (
                                    <Check className="size-4 shrink-0 text-primary" />
                                )}
                            </li>
                        ))}
                        {shown.length === 0 && (
                            <li className="px-2.5 py-2 text-muted-foreground">
                                {emptyText}
                            </li>
                        )}
                        {onCreate && (
                            <li
                                role="option"
                                aria-selected={false}
                                onMouseDown={(e) => {
                                    e.preventDefault();
                                    const q = query.trim();
                                    close();
                                    input.current?.blur();
                                    onCreate(q);
                                }}
                                className="mt-1 flex cursor-pointer items-center gap-2 rounded-md border-t px-2.5 py-2.5 font-medium text-primary hover:bg-accent"
                            >
                                <Plus className="size-4" />
                                {createLabel}
                                {query.trim() && ` “${query.trim()}”`}
                            </li>
                        )}
                        {shown.length > LIMIT && (
                            <li className="px-2.5 py-1.5 text-xs text-muted-foreground">
                                +{shown.length - LIMIT} lainnya. Ketik untuk
                                mempersempit.
                            </li>
                        )}
                    </ul>,
                    box.host,
                )}
        </div>
    );
}

export function Field({
    label,
    children,
    hint,
    error,
}: {
    label: string;
    children: ReactNode;
    hint?: string;
    error?: string;
}) {
    const long = !!hint && hint.length > 48;

    return (
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-2">
            <div className="flex h-5 items-center gap-1">
                <Label>{label}</Label>
                {long && <InfoTip label={`Info ${label}`}>{hint}</InfoTip>}
            </div>
            {children}
            {hint && !long && (
                <p className="text-xs text-muted-foreground">{hint}</p>
            )}
            {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
    );
}

export function TextArea({ className, ...props }: ComponentProps<'textarea'>) {
    return (
        <textarea
            {...props}
            className={cn(
                'min-h-20 w-full rounded-xl border border-input bg-card px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
                className,
            )}
        />
    );
}

/** Integer rupiah input. Shows grouped digits, keeps a plain number in state. */
export function MoneyInput({
    value,
    onChange,
    className,
    ...props
}: { value: number | ''; onChange: (v: number | '') => void } & Omit<
    ComponentProps<'input'>,
    'value' | 'onChange'
>) {
    return (
        <input
            {...props}
            inputMode="numeric"
            onFocus={(e) => e.target.select()}
            className={cn(
                'h-11 w-full rounded-xl border border-input bg-card px-3 text-right text-base tabular-nums outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:h-14 max-sm:text-2xl max-sm:font-semibold',
                className,
            )}
            value={value === '' ? '' : value.toLocaleString('id-ID')}
            onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                onChange(digits === '' ? '' : Number(digits));
            }}
        />
    );
}

function flattenNodes(node: ReactNode): ReactNode[] {
    return Children.toArray(node).flatMap((child) =>
        isValidElement(child) && child.type === Fragment
            ? flattenNodes((child.props as { children?: ReactNode }).children)
            : [child],
    );
}

/**
 * Number field for counting on a phone: big digits, tapping selects the old value, and the
 * keyboard's next key jumps to the following field.
 */
export function QtyInput({ className, ...props }: ComponentProps<'input'>) {
    return (
        <Input
            type="number"
            min={0}
            step="any"
            inputMode="decimal"
            enterKeyHint="next"
            placeholder="0"
            {...props}
            data-qty
            onFocus={(e) => e.target.select()}
            onWheel={(e) => e.currentTarget.blur()}
            onKeyDown={(e) => {
                if (e.key !== 'Enter') {
                    return;
                }

                e.preventDefault();
                const fields = [
                    ...document.querySelectorAll<HTMLInputElement>(
                        'input[data-qty]',
                    ),
                ].filter((el) => el.offsetParent !== null);
                const next = fields[fields.indexOf(e.currentTarget) + 1];

                if (next) {
                    next.focus();
                } else {
                    e.currentTarget.blur();
                }
            }}
            className={cn(
                'h-11 text-right tabular-nums max-sm:h-14 max-sm:text-2xl max-sm:font-semibold',
                className,
            )}
        />
    );
}

export function PageHeader({
    title,
    actions,
    subtitle,
}: {
    title: string;
    subtitle?: string;
    actions?: ReactNode;
}) {
    // Three or more actions become an even two-column block on phones instead of ragged wrapped chips.
    const items = flattenNodes(actions);
    const count = items.length;
    const crowded = count >= 3;

    return (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
            <div>
                <div className="flex items-center gap-1.5">
                    <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
                        {title}
                    </h1>
                    {subtitle && subtitle.length > 60 && (
                        <InfoTip label={`Info ${title}`}>{subtitle}</InfoTip>
                    )}
                </div>
                {subtitle && subtitle.length <= 60 && (
                    <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">
                        {subtitle}
                    </p>
                )}
            </div>
            {crowded ? (
                <div
                    className={cn(
                        'grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center',
                        '[&>*]:h-auto [&>*]:min-h-11 [&>*]:w-full [&>*]:justify-center [&>*]:text-center [&>*]:leading-tight [&>*]:whitespace-normal sm:[&>*]:min-h-0 sm:[&>*]:w-auto sm:[&>*]:whitespace-nowrap',
                        count % 2 === 1 && 'max-sm:[&>:last-child]:col-span-2',
                    )}
                >
                    {actions}
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2">
                    {actions}
                </div>
            )}
        </div>
    );
}

/** KPI tiles: two columns on phones, then as many as fit without clipping money. */
export function StatGrid({
    children,
    className,
}: {
    children: ReactNode;
    className?: string;
}) {
    return (
        <div
            className={cn(
                'grid grid-cols-2 gap-3 lg:grid-cols-[repeat(auto-fit,minmax(12.5rem,1fr))] max-lg:[&>:last-child:nth-child(odd)]:col-span-2',
                className,
            )}
        >
            {children}
        </div>
    );
}

export function Stat({
    label,
    value,
    hint,
    emphasis,
    icon: Icon,
    info,
}: {
    label: string;
    value: ReactNode;
    hint?: ReactNode;
    /** The one headline figure of a page (e.g. Net Sales): tinted tile. */
    emphasis?: boolean;
    icon?: ComponentType<{ className?: string }>;
    /** What the number means, behind an "i" instead of a sentence on the page. */
    info?: ReactNode;
}) {
    return (
        <div
            className={cn(
                'min-w-0 overflow-hidden rounded-[14px] border bg-card p-3.5 shadow-xs sm:p-4',
                emphasis && 'border-primary/30 bg-primary/[.06]',
            )}
        >
            <div className="flex items-start justify-between gap-2">
                <p className="flex min-w-0 items-center gap-1 text-[13px] leading-snug text-muted-foreground">
                    {label}
                    {info && <InfoTip label={`Arti ${label}`}>{info}</InfoTip>}
                </p>
                {Icon && (
                    <span
                        aria-hidden
                        className={cn(
                            'grid size-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground',
                            emphasis && 'bg-primary/10 text-primary',
                        )}
                    >
                        <Icon className="size-4" />
                    </span>
                )}
            </div>
            <p className="mt-1 min-w-0 font-display text-xl font-semibold tracking-tight break-words tabular-nums sm:text-2xl [&_.inline-flex]:max-w-full [&_.inline-flex]:flex-wrap">
                {value}
            </p>
            {hint && (
                <p className="mt-1 min-w-0 text-xs break-words text-muted-foreground">
                    {hint}
                </p>
            )}
        </div>
    );
}

function textOf(node: ReactNode): string {
    if (node === null || node === undefined || typeof node === 'boolean') {
        return '';
    }

    if (typeof node === 'string' || typeof node === 'number') {
        return String(node);
    }

    if (Array.isArray(node)) {
        return node.map(textOf).join(' ');
    }

    if (isValidElement(node)) {
        return textOf((node.props as { children?: ReactNode }).children);
    }

    return '';
}

/** "Rp1.164.500", "5.000 g", "12%", "1,5" -> number (Indonesian formatting); null when there is none. */
function numberOf(text: string): number | null {
    const m = text.replace(/\s/g, '').match(/-?\d[\d.,]*/);

    if (!m) {
        return null;
    }

    let t = m[0];

    if (t.includes(',')) {
        t = t.replace(/\./g, '').replace(',', '.');
    } else if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) {
        t = t.replace(/\./g, '');
    }

    const n = Number(t);

    return Number.isFinite(n) ? n : null;
}

type Sort = { col: number; dir: 'asc' | 'desc' } | null;

/** Columns holding free text or timestamps never become drop-down filters (use the search box). */
const FREE_TEXT = [
    'Detail',
    'Catatan',
    'Keterangan',
    'Alasan',
    'Waktu',
    'Tanggal',
    'Pemasok',
    'Toko / pemasok',
];

/**
 * Data table for lists and reports: search box, drop-down filters for columns with few distinct values, and
 * sorting by clicking a column header. Collapses to cards on phones (first column is the card title), where a
 * "Urutkan" control replaces the headers. Everything works on the rows already on the page.
 *
 * `toolbar` hides search and filters (when the page has its own); `sortable={false}` keeps the given order
 * (statements with subtotals). The "Aksi" column is never searched, filtered or sorted.
 */
const INTERACTIVE =
    'button, a, input, select, textarea, label, [role="button"]';

/** Click and Enter on a row open it, unless the click landed on a control inside the row. */
function rowOpener(row: number, onRowClick?: (row: number) => void) {
    if (!onRowClick) {
        return {};
    }

    return {
        tabIndex: 0,
        onClick: (e: MouseEvent<HTMLElement>) => {
            if (!(e.target as HTMLElement).closest(INTERACTIVE)) {
                onRowClick(row);
            }
        },
        onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
            if (e.key === 'Enter' && e.target === e.currentTarget) {
                onRowClick(row);
            }
        },
    };
}

export function ResponsiveTable({
    headers,
    rows,
    empty = 'Belum ada data.',
    numeric = [],
    toolbar,
    sortable = true,
    footer,
    onRowClick,
}: {
    headers: string[];
    rows: ReactNode[][];
    empty?: string;
    numeric?: number[];
    toolbar?: boolean;
    sortable?: boolean;
    /** A totals row shown under the table (and as the last card on phones). */
    footer?: ReactNode[];
    /** Makes each row open something; gets the row's index in `rows`. Clicks on buttons and links inside the row keep their own job. */
    onRowClick?: (row: number) => void;
}) {
    const [query, setQuery] = useState('');
    const [filters, setFilters] = useState<Record<number, string>>({});
    const [sort, setSort] = useState<Sort>(null);
    // long reports draw in steps; searching and sorting still cover every row
    const [limit, setLimit] = useState(50);

    const isAction = (i: number) => headers[i] === 'Aksi' || headers[i] === '';
    const texts = useMemo(() => rows.map((r) => r.map(textOf)), [rows]);
    const hasText = (i: number) =>
        texts.some((r) => (r[i] ?? '').trim() !== '');
    const canSort = (i: number) => sortable && !isAction(i) && hasText(i);

    // columns with a handful of distinct short values become drop-down filters
    const filterable = useMemo(() => {
        if (rows.length < 6) {
            return [] as { col: number; values: string[] }[];
        }

        const out: { col: number; values: string[] }[] = [];

        headers.forEach((_, i) => {
            if (
                isAction(i) ||
                numeric.includes(i) ||
                FREE_TEXT.includes(headers[i])
            ) {
                return;
            }

            const values = [
                ...new Set(
                    texts.map((r) => (r[i] ?? '').trim()).filter(Boolean),
                ),
            ];

            if (
                values.length >= 2 &&
                values.length <= 10 &&
                values.every((v) => v.length <= 28) &&
                values.length < rows.length
            ) {
                out.push({
                    col: i,
                    values: values.sort((a, b) => a.localeCompare(b, 'id')),
                });
            }
        });

        return out.slice(0, 3);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [texts, headers, numeric, rows.length]);

    const order = useMemo(() => {
        const q = query.trim().toLowerCase();
        let idx = rows
            .map((_, i) => i)
            .filter((i) => {
                const t = texts[i];

                if (
                    q &&
                    !t.some(
                        (cell, c) =>
                            !isAction(c) && cell.toLowerCase().includes(q),
                    )
                ) {
                    return false;
                }

                return Object.entries(filters).every(
                    ([c, v]) => !v || (t[Number(c)] ?? '').trim() === v,
                );
            });

        if (sort) {
            const col = sort.col;
            const nums = idx.map((i) => numberOf(texts[i][col] ?? ''));
            const useNumbers =
                numeric.includes(col) ||
                (idx.length > 0 && nums.every((n) => n !== null));
            const dir = sort.dir === 'asc' ? 1 : -1;
            idx = [...idx].sort((a, b) => {
                if (useNumbers) {
                    const na = numberOf(texts[a][col] ?? '');
                    const nb = numberOf(texts[b][col] ?? '');

                    if (na === null || nb === null) {
                        return na === nb ? 0 : na === null ? 1 : -1;
                    }

                    return (na - nb) * dir;
                }

                return (
                    (texts[a][col] ?? '').localeCompare(
                        texts[b][col] ?? '',
                        'id',
                        { numeric: true, sensitivity: 'base' },
                    ) * dir
                );
            });
        }

        return idx;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows, texts, query, filters, sort, numeric]);

    const visible = order.slice(0, limit);

    if (rows.length === 0) {
        return (
            <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                {empty}
            </p>
        );
    }

    const showToolbar = toolbar ?? rows.length > 5;
    const toggle = (col: number) =>
        setSort((s) =>
            s?.col !== col
                ? { col, dir: 'asc' }
                : s.dir === 'asc'
                  ? { col, dir: 'desc' }
                  : null,
        );
    const active = query !== '' || Object.values(filters).some(Boolean);
    const sortableCols = headers.map((_, i) => i).filter(canSort);

    return (
        <div className="grid gap-2">
            {(showToolbar || sortableCols.length > 0) && (
                <div className="flex flex-wrap items-center gap-2">
                    {showToolbar && (
                        <div className="relative w-full sm:w-64">
                            <Search
                                aria-hidden
                                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                            />
                            <input
                                type="search"
                                aria-label="Cari di tabel"
                                placeholder="Cari…"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                className="h-10 w-full rounded-xl border border-input bg-card pr-3 pl-9 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            />
                        </div>
                    )}
                    {showToolbar &&
                        filterable.map((f) => (
                            <div key={f.col} className="w-full sm:w-44">
                                <Select
                                    aria-label={`Filter ${headers[f.col]}`}
                                    className="h-10"
                                    value={filters[f.col] ?? ''}
                                    onChange={(e) =>
                                        setFilters({
                                            ...filters,
                                            [f.col]: e.target.value,
                                        })
                                    }
                                >
                                    <option value="">
                                        Semua {headers[f.col].toLowerCase()}
                                    </option>
                                    {f.values.map((v) => (
                                        <option key={v} value={v}>
                                            {v}
                                        </option>
                                    ))}
                                </Select>
                            </div>
                        ))}
                    {sortableCols.length > 0 && (
                        <div className="flex w-full items-center gap-1.5 xl:hidden">
                            <Select
                                aria-label="Urutkan"
                                className="h-10"
                                value={sort?.col ?? ''}
                                onChange={(e) =>
                                    setSort(
                                        e.target.value === ''
                                            ? null
                                            : {
                                                  col: Number(e.target.value),
                                                  dir: sort?.dir ?? 'asc',
                                              },
                                    )
                                }
                            >
                                <option value="">Urutkan…</option>
                                {sortableCols.map((i) => (
                                    <option key={i} value={i}>
                                        {headers[i]}
                                    </option>
                                ))}
                            </Select>
                            {sort && (
                                <button
                                    type="button"
                                    aria-label={
                                        sort.dir === 'asc'
                                            ? 'Urut naik'
                                            : 'Urut turun'
                                    }
                                    className="grid size-10 shrink-0 place-items-center rounded-[14px] border bg-card"
                                    onClick={() =>
                                        setSort({
                                            col: sort.col,
                                            dir:
                                                sort.dir === 'asc'
                                                    ? 'desc'
                                                    : 'asc',
                                        })
                                    }
                                >
                                    {sort.dir === 'asc' ? (
                                        <ArrowUp className="size-4" />
                                    ) : (
                                        <ArrowDown className="size-4" />
                                    )}
                                </button>
                            )}
                        </div>
                    )}
                    {active && (
                        <button
                            type="button"
                            className="text-sm text-primary underline"
                            onClick={() => {
                                setQuery('');
                                setFilters({});
                            }}
                        >
                            Hapus filter
                        </button>
                    )}
                    {(showToolbar || active) && (
                        <span
                            className="ml-auto text-xs text-muted-foreground"
                            aria-live="polite"
                        >
                            {order.length} dari {rows.length} baris
                        </span>
                    )}
                </div>
            )}

            {order.length === 0 ? (
                <p className="rounded-2xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                    Tidak ada baris yang cocok.
                </p>
            ) : (
                <>
                    <div className="hidden overflow-x-auto rounded-[14px] border bg-card shadow-xs xl:block">
                        <table className="w-full text-sm">
                            <thead className="border-b">
                                <tr>
                                    {headers.map((h, i) => {
                                        const right =
                                            numeric.includes(i) || h === 'Aksi';
                                        const current =
                                            sort?.col === i ? sort.dir : null;

                                        return (
                                            <th
                                                key={h + i}
                                                aria-sort={
                                                    current === 'asc'
                                                        ? 'ascending'
                                                        : current === 'desc'
                                                          ? 'descending'
                                                          : undefined
                                                }
                                                className={cn(
                                                    'px-4 py-2.5 text-left text-xs font-medium text-muted-foreground',
                                                    right && 'text-right',
                                                )}
                                            >
                                                {canSort(i) ? (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            toggle(i)
                                                        }
                                                        className={cn(
                                                            'inline-flex items-center gap-1 rounded hover:text-primary focus-visible:ring-2 focus-visible:ring-ring',
                                                            right &&
                                                                'flex-row-reverse',
                                                        )}
                                                    >
                                                        {h}
                                                        {current === 'asc' ? (
                                                            <ArrowUp className="size-3.5 text-primary" />
                                                        ) : current ===
                                                          'desc' ? (
                                                            <ArrowDown className="size-3.5 text-primary" />
                                                        ) : (
                                                            <ArrowUpDown className="size-3.5 opacity-30" />
                                                        )}
                                                    </button>
                                                ) : (
                                                    h
                                                )}
                                            </th>
                                        );
                                    })}
                                </tr>
                            </thead>
                            <tbody>
                                {visible.map((r) => (
                                    <tr
                                        key={r}
                                        className={cn(
                                            'border-t transition-colors first:border-t-0 hover:bg-muted/40',
                                            onRowClick && 'cursor-pointer',
                                        )}
                                        {...rowOpener(r, onRowClick)}
                                    >
                                        {rows[r].map((cell, i) => (
                                            <td
                                                key={i}
                                                className={cn(
                                                    'px-4 py-3',
                                                    headers[i] === 'Aksi' &&
                                                        'whitespace-nowrap [&>*]:ml-auto [&>*]:max-w-[20rem] [&>*]:flex-wrap [&>*]:justify-end',
                                                    headers[i] === 'Aksi' &&
                                                        "[&_button[class*='border-input']]:border-transparent [&_button[class*='border-input']]:bg-transparent [&_button[class*='border-input']:hover]:bg-accent",
                                                    numeric.includes(i) &&
                                                        'text-right tabular-nums',
                                                )}
                                            >
                                                {cell}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                            {footer && (
                                <tfoot className="border-t bg-muted/40 font-semibold">
                                    <tr>
                                        {footer.map((cell, i) => (
                                            <td
                                                key={i}
                                                className={cn(
                                                    'px-4 py-3',
                                                    numeric.includes(i) &&
                                                        'text-right tabular-nums',
                                                )}
                                            >
                                                {cell}
                                            </td>
                                        ))}
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    </div>
                    <div className="grid gap-2 md:grid-cols-2 xl:hidden">
                        {visible.map((r) => (
                            <div
                                key={r}
                                className={cn(
                                    'min-w-0 rounded-[14px] border bg-card p-3.5',
                                    onRowClick &&
                                        'cursor-pointer active:bg-muted/40',
                                )}
                                {...rowOpener(r, onRowClick)}
                            >
                                <p className="min-w-0 font-semibold break-words">
                                    {rows[r][0]}
                                </p>
                                <dl className="mt-1 grid gap-0.5 text-sm">
                                    {rows[r].slice(1).map((cell, i) =>
                                        isAction(i + 1) ? null : (
                                            <div
                                                key={i}
                                                className="flex items-start justify-between gap-3"
                                            >
                                                <dt className="shrink-0 text-muted-foreground">
                                                    {headers[i + 1]}
                                                </dt>
                                                <dd className="min-w-0 text-right break-words tabular-nums">
                                                    {cell}
                                                </dd>
                                            </div>
                                        ),
                                    )}
                                </dl>
                                {rows[r].some(
                                    (cell, i) =>
                                        i > 0 &&
                                        isAction(i) &&
                                        cell !== null &&
                                        cell !== undefined &&
                                        cell !== false &&
                                        cell !== '',
                                ) ? (
                                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 [&_button]:min-h-10">
                                        {rows[r].map((cell, i) =>
                                            i > 0 && isAction(i) ? (
                                                <Fragment key={i}>
                                                    {cell}
                                                </Fragment>
                                            ) : null,
                                        )}
                                    </div>
                                ) : null}
                            </div>
                        ))}
                        {footer && (
                            <div className="min-w-0 rounded-xl border-2 bg-muted/40 p-3.5 font-semibold md:col-span-2">
                                <p className="break-words">{footer[0]}</p>
                                <dl className="mt-1 grid gap-0.5 text-sm">
                                    {footer.slice(1).map((cell, i) =>
                                        cell === '' || cell === null ? null : (
                                            <div
                                                key={i}
                                                className="flex items-start justify-between gap-3"
                                            >
                                                <dt className="shrink-0 font-normal text-muted-foreground">
                                                    {headers[i + 1]}
                                                </dt>
                                                <dd className="min-w-0 text-right break-words tabular-nums">
                                                    {cell}
                                                </dd>
                                            </div>
                                        ),
                                    )}
                                </dl>
                            </div>
                        )}
                    </div>
                    {order.length > limit && (
                        <Button
                            type="button"
                            variant="outline"
                            className="h-11 justify-self-center"
                            onClick={() => setLimit(limit + 100)}
                        >
                            Tampilkan lebih banyak ({order.length - limit} lagi)
                        </Button>
                    )}
                </>
            )}
        </div>
    );
}

/** The rarer actions of a table row behind one button, so rows stay one line high. */
export function RowMenu({
    label,
    items,
}: {
    label: string;
    items: (
        | { label: string; onSelect: () => void; destructive?: boolean }
        | false
    )[];
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    size="icon"
                    variant="ghost"
                    className="size-9 shrink-0"
                    aria-label={label}
                >
                    <Ellipsis />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-48">
                {items.map(
                    (item) =>
                        item && (
                            <DropdownMenuItem
                                key={item.label}
                                className="min-h-10"
                                variant={
                                    item.destructive ? 'destructive' : 'default'
                                }
                                onSelect={item.onSelect}
                            >
                                {item.label}
                            </DropdownMenuItem>
                        ),
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export function Tabs<T extends string>({
    value,
    onChange,
    tabs,
}: {
    value: T;
    onChange: (v: T) => void;
    tabs: { id: T; label: string }[];
}) {
    return (
        <div
            role="tablist"
            className="flex w-fit max-w-full [scrollbar-width:none] gap-0.5 overflow-x-auto rounded-xl border bg-muted p-1 max-sm:w-full max-sm:flex-wrap max-sm:*:flex-1 [&::-webkit-scrollbar]:hidden"
        >
            {tabs.map((tb) => (
                <button
                    key={tb.id}
                    // tabs are used inside forms, where a button submits unless told otherwise
                    type="button"
                    role="tab"
                    aria-selected={value === tb.id}
                    onClick={() => onChange(tb.id)}
                    className={cn(
                        'h-10 shrink-0 rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
                        value === tb.id
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                    )}
                >
                    {tb.label}
                </button>
            ))}
        </div>
    );
}
