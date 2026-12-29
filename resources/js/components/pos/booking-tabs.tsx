import { Link, usePage } from '@inertiajs/react';

/** Switches between dine-in and Ramadan bookings. Out of season there is only dine-in, so nothing shows. */
export function BookingTabs({
    current,
    ramadan,
}: {
    current: 'dinein' | 'ramadan';
    ramadan: boolean;
}) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };

    if (!ramadan) {
        return null;
    }

    const manages =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes('record-dp');
    const sees =
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes('view-bookings');
    const tabs = [
        {
            id: 'dinein',
            label: 'Dine-in',
            href: manages ? '/dp' : '/booking-list?type=dinein',
        },
        ...(sees
            ? [{ id: 'ramadan', label: 'Ramadhan', href: '/booking-list' }]
            : []),
    ];

    return (
        <nav
            aria-label="Jenis booking"
            className="flex gap-1 rounded-xl border bg-muted p-1 sm:w-fit"
        >
            {tabs.map((t) => (
                <Link
                    key={t.id}
                    href={t.href}
                    aria-current={t.id === current ? 'page' : undefined}
                    className={`grid h-10 flex-1 place-items-center rounded-lg px-5 text-sm font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none sm:flex-none ${t.id === current ? 'bg-card shadow-sm' : 'text-muted-foreground'}`}
                >
                    {t.label}
                </Link>
            ))}
        </nav>
    );
}
