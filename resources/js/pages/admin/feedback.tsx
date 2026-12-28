import { Head, Link, router } from '@inertiajs/react';
import { Field, PageHeader } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Row = {
    id: number;
    at: string;
    table: string;
    rating: number;
    label: string;
    message: string | null;
    name: string | null;
};
type Props = {
    filters: { from: string; to: string };
    enabled: boolean;
    counts: { rating: number; label: string; count: number }[];
    rows: {
        data: Row[];
        total: number;
        prev_page_url: string | null;
        next_page_url: string | null;
    };
};

export default function FeedbackPage({
    filters,
    enabled,
    counts,
    rows,
}: Props) {
    const filter = (next: Partial<Props['filters']>) =>
        router.get(
            '/admin/feedback',
            { ...filters, ...next },
            { preserveState: true },
        );

    return (
        <>
            <Head title="Kritik & Saran" />
            <div className="mx-auto grid w-full max-w-[1100px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Kritik & saran"
                    subtitle={`${rows.total} masukan dari QR meja.`}
                />

                {!enabled && (
                    <p className="rounded-xl border bg-card p-4 text-sm">
                        Form di QR meja belum aktif. Nyalakan di{' '}
                        <Link href="/admin/settings" className="underline">
                            Pengaturan
                        </Link>
                        .
                    </p>
                )}

                <div className="grid grid-cols-2 gap-3 sm:flex">
                    <Field label="Dari">
                        <Input
                            type="date"
                            value={filters.from}
                            max={filters.to}
                            onChange={(e) =>
                                e.target.value &&
                                filter({ from: e.target.value })
                            }
                        />
                    </Field>
                    <Field label="Sampai">
                        <Input
                            type="date"
                            value={filters.to}
                            min={filters.from}
                            onChange={(e) =>
                                e.target.value && filter({ to: e.target.value })
                            }
                        />
                    </Field>
                </div>

                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {counts.map((c) => (
                        <div
                            key={c.rating}
                            className="rounded-xl border bg-card p-4"
                        >
                            <dt className="text-sm text-muted-foreground">
                                {c.label}
                            </dt>
                            <dd className="text-2xl font-semibold tabular-nums">
                                {c.count}
                            </dd>
                        </div>
                    ))}
                </dl>

                {rows.data.length === 0 ? (
                    <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                        Belum ada masukan pada rentang ini.
                    </p>
                ) : (
                    <ul className="divide-y rounded-xl border bg-card">
                        {rows.data.map((r) => (
                            <li key={r.id} className="grid gap-1.5 p-4">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    <Badge
                                        variant={
                                            r.rating === 1
                                                ? 'destructive'
                                                : 'secondary'
                                        }
                                    >
                                        {r.label}
                                    </Badge>
                                    <span className="text-sm text-muted-foreground">
                                        Meja {r.table} · {r.at}
                                        {r.name ? ` · ${r.name}` : ''}
                                    </span>
                                </div>
                                {r.message && (
                                    <p className="text-sm break-words">
                                        {r.message}
                                    </p>
                                )}
                            </li>
                        ))}
                    </ul>
                )}

                {(rows.prev_page_url || rows.next_page_url) && (
                    <div className="flex justify-end gap-2">
                        {rows.prev_page_url && (
                            <Button asChild variant="outline">
                                <Link href={rows.prev_page_url}>
                                    Sebelumnya
                                </Link>
                            </Button>
                        )}
                        {rows.next_page_url && (
                            <Button asChild variant="outline">
                                <Link href={rows.next_page_url}>
                                    Berikutnya
                                </Link>
                            </Button>
                        )}
                    </div>
                )}
            </div>
        </>
    );
}
