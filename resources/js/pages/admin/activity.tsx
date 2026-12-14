import { Head, router } from '@inertiajs/react';
import { Field, PageHeader, Select } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

type Row = {
    id: number;
    at: string;
    actor: string;
    event: string;
    group: string;
    detail: string;
};
type Props = {
    filters: {
        from: string;
        to: string;
        user_id: number | null;
        group: string | null;
        q: string | null;
    };
    rows: Row[];
    users: { id: number; name: string }[];
    groups: { key: string; label: string }[];
};

export default function ActivityPage({ filters, rows, users, groups }: Props) {
    const qs = (format: string) =>
        new URLSearchParams(
            Object.entries({ ...filters, format }).filter(
                ([, v]) => v !== null && v !== '',
            ) as [string, string][],
        ).toString();

    return (
        <>
            <Head title="Jejak Aktivitas" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Jejak aktivitas"
                    subtitle="Siapa melakukan apa dan kapan: pesanan, pembayaran, shift, stok, dan pengaturan."
                    actions={
                        <>
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href={`/admin/activity/export?${qs('xlsx')}`}
                                >
                                    Unduh Excel
                                </a>
                            </Button>
                            <Button asChild variant="outline" className="h-11">
                                <a href={`/admin/activity/export?${qs('pdf')}`}>
                                    Unduh PDF
                                </a>
                            </Button>
                        </>
                    }
                />
                <form
                    className="grid grid-cols-2 items-end gap-3 rounded-[14px] border bg-card p-3 sm:flex sm:flex-wrap [&>button]:col-span-2 sm:[&>button]:col-span-1"
                    onSubmit={(e) => {
                        e.preventDefault();
                        const data = Object.fromEntries(
                            [...new FormData(e.currentTarget).entries()].filter(
                                ([, v]) => v !== '',
                            ),
                        );
                        router.get('/admin/activity', data, {
                            preserveState: true,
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
                    <Field label="Pelaku">
                        <Select
                            name="user_id"
                            defaultValue={filters.user_id ?? ''}
                        >
                            <option value="">Semua orang</option>
                            {users.map((u) => (
                                <option key={u.id} value={u.id}>
                                    {u.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Field label="Kelompok">
                        <Select name="group" defaultValue={filters.group ?? ''}>
                            <option value="">Semua</option>
                            {groups.map((g) => (
                                <option key={g.key} value={g.key}>
                                    {g.label}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <Button className="h-11" type="submit">
                        Tampilkan
                    </Button>
                </form>

                {rows.length >= 800 && (
                    <p
                        role="status"
                        className="rounded-lg bg-warning-soft p-3 text-sm text-warning"
                    >
                        Menampilkan 800 aktivitas terbaru. Persempit tanggal,
                        pelaku, atau kelompok untuk melihat yang lebih lama.
                    </p>
                )}

                {rows.length === 0 ? (
                    <p className="rounded-[14px] border bg-card p-6 text-center text-sm text-muted-foreground">
                        Belum ada aktivitas pada periode ini.
                    </p>
                ) : (
                    <section className="divide-y overflow-hidden rounded-[14px] border bg-card">
                        {rows.map((r) => (
                            <div
                                key={r.id}
                                className="flex items-start gap-3 px-[18px] py-3.5"
                            >
                                <span className="w-28 shrink-0 pt-2 text-[13px] text-muted-foreground tabular-nums">
                                    {r.at}
                                </span>
                                <span
                                    aria-hidden
                                    className="grid size-9 shrink-0 place-items-center rounded-full bg-foreground text-xs font-bold text-background"
                                >
                                    {r.actor
                                        .split(/\s+/)
                                        .filter(Boolean)
                                        .slice(0, 2)
                                        .map((w) => w[0]?.toUpperCase())
                                        .join('') || '?'}
                                </span>
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <strong>{r.actor}</strong>
                                        <span>{r.event}</span>
                                        <Badge variant="neutral">
                                            {r.group}
                                        </Badge>
                                    </div>
                                    {r.detail && (
                                        <p className="mt-0.5 text-[13px] break-words text-muted-foreground">
                                            {r.detail}
                                        </p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </section>
                )}
            </div>
        </>
    );
}
