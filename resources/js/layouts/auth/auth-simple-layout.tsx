import { usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { BrandMark } from '@/components/brand-mark';
import type { AuthLayoutProps } from '@/types';

function useLocalClock() {
    const tick = () => {
        const d = new Date();
        return {
            time: d.toLocaleTimeString('id-ID', {
                hour: '2-digit',
                minute: '2-digit',
            }),
            date: d.toLocaleDateString('id-ID', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
            }),
        };
    };
    const [clock, setClock] = useState(tick);

    useEffect(() => {
        const id = window.setInterval(() => setClock(tick()), 15_000);
        return () => window.clearInterval(id);
    }, []);

    return clock;
}

export default function AuthSimpleLayout({
    children,
    title,
    description,
}: AuthLayoutProps) {
    const { brand } = usePage().props;
    const clock = useLocalClock();

    return (
        <div className="relative flex min-h-svh flex-col items-center justify-center bg-background p-5 sm:p-8">
            <div className="absolute top-7 left-8 hidden items-center gap-3 sm:flex">
                <BrandMark className="size-10 rounded-[11px]" />
                <span className="text-base font-semibold">{brand.name}</span>
            </div>
            <div className="absolute top-7 right-8 hidden text-right sm:block">
                <p className="font-display text-[22px] font-semibold tabular-nums">
                    {clock.time}
                </p>
                <p className="text-[13px] text-muted-foreground">{clock.date}</p>
            </div>

            <div className="w-full max-w-[27.5rem]">
                <div className="mb-6 flex flex-col items-center gap-3 text-center sm:hidden">
                    <BrandMark />
                    <p className="text-lg font-bold tracking-tight">
                        {brand.name}
                    </p>
                </div>
                <div className="rounded-[20px] border bg-card p-6 sm:p-8">
                    <div className="mb-6 space-y-1.5 text-center">
                        <h1 className="font-display text-[26px] font-semibold tracking-tight">
                            {title}
                        </h1>
                        {description && (
                            <p className="text-[15px] leading-snug text-muted-foreground">
                                {description}
                            </p>
                        )}
                    </div>
                    {children}
                </div>
            </div>
        </div>
    );
}
