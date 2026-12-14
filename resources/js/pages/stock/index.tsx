import { Head, Link } from '@inertiajs/react';
import { useState } from 'react';
import { PageHeader, ResponsiveTable } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { dateId, rupiah } from '@/lib/format';
import { StockShare } from '@/components/pos/stock-share';

type Ingredient = {
    id: number;
    name: string;
    unit: string;
    stock: number;
    min_stock: number;
    low: boolean;
    value: number | null;
    counted_at: string | null;
};

const num = (n: number) =>
    n.toLocaleString('id-ID', { maximumFractionDigits: 3 });

export default function StockList({
    ingredients,
    canCount,
    canBuy,
    canWaste,
    showValue,
}: {
    ingredients: Ingredient[];
    canCount: boolean;
    canBuy: boolean;
    canWaste: boolean;
    showValue: boolean;
}) {
    const [q, setQ] = useState('');
    const [filter, setFilter] = useState<'all' | 'low' | 'out'>('all');
    const isOut = (i: Ingredient) => i.stock <= 0;
    const shown = ingredients.filter(
        (i) =>
            i.name.toLowerCase().includes(q.toLowerCase()) &&
            (filter === 'all' ||
                (filter === 'out' ? isOut(i) : i.low && !isOut(i))),
    );
    const outCount = ingredients.filter(isOut).length;
    const lowCount = ingredients.filter((i) => i.low).length - outCount;
    const totalValue = ingredients.reduce((a, i) => a + (i.value ?? 0), 0);

    return (
        <>
            <Head title="Daftar Stok" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Daftar stok"
                    subtitle="Jumlah bahan yang tercatat saat ini."
                    actions={
                        <>
                            {canBuy && (
                                <Button asChild variant="outline" size="lg">
                                    <Link
                                        href={
                                            lowCount > 0
                                                ? '/stock/purchase?menipis=1'
                                                : '/stock/purchase'
                                        }
                                    >
                                        Belanja
                                    </Link>
                                </Button>
                            )}
                            {canCount && (
                                <Button asChild variant="outline" size="lg">
                                    <Link href="/stock/count">Opname</Link>
                                </Button>
                            )}
                            {canWaste && (
                                <Button asChild variant="outline" size="lg">
                                    <Link href="/stock/waste">
                                        Bahan terbuang
                                    </Link>
                                </Button>
                            )}
                        </>
                    }
                />
                <StockShare />
                <div className="flex flex-wrap items-center gap-2">
                    <Input
                        className="h-11 max-w-xs"
                        placeholder="Cari bahan…"
                        value={q}
                        onChange={(e) => setQ(e.target.value)}
                    />
                    {(
                        [
                            ['all', `Semua · ${ingredients.length}`],
                            ['low', `Menipis · ${lowCount}`],
                            ['out', `Habis · ${outCount}`],
                        ] as const
                    ).map(([k, label]) => (
                        <button
                            key={k}
                            type="button"
                            aria-pressed={filter === k}
                            onClick={() => setFilter(k)}
                            className={cn(
                                'h-10 rounded-full border px-4 text-sm font-medium',
                                filter === k
                                    ? 'border-foreground bg-foreground text-background'
                                    : 'bg-card text-foreground/80',
                            )}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                <ResponsiveTable
                    toolbar={false}
                    headers={[
                        'Bahan',
                        'Stok',
                        'Batas minimum',
                        ...(showValue ? ['Nilai'] : []),
                        'Terakhir dihitung',
                        'Status',
                    ]}
                    numeric={showValue ? [1, 2, 3] : [1, 2]}
                    footer={
                        showValue
                            ? [
                                  'Total nilai stok',
                                  '',
                                  '',
                                  rupiah(totalValue),
                                  '',
                                  '',
                              ]
                            : undefined
                    }
                    empty="Tidak ada bahan."
                    rows={shown.map((i) => [
                        <span key={i.id} className="font-medium">
                            {i.name}
                        </span>,
                        <span
                            key="s"
                            className={cn(
                                'font-semibold',
                                i.low && 'text-danger',
                            )}
                        >
                            {num(i.stock)} {i.unit}
                        </span>,
                        `${num(i.min_stock)} ${i.unit}`,
                        ...(showValue ? [rupiah(i.value ?? 0)] : []),
                        i.counted_at ? dateId(i.counted_at) : 'Belum pernah',
                        isOut(i) ? (
                            <Badge key="s2" variant="danger">
                                Habis
                            </Badge>
                        ) : i.low ? (
                            <Badge key="s2" variant="warning">
                                Menipis
                            </Badge>
                        ) : (
                            <Badge key="s2" variant="success">
                                Aman
                            </Badge>
                        ),
                    ])}
                />
            </div>
        </>
    );
}
