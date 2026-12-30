import { Link, usePage } from '@inertiajs/react';

/** Switches between the kinds of booking. With only one kind to show, nothing shows. */
export function BookingTabs({
    current,
    ramadan,
}: {
    current: 'dinein' | 'event' | 'ramadan';
    ramadan: boolean;
}) {
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    };

    const can = (permission: string) =>
        !!who.roles?.includes('owner') ||
        !!who.permissions?.includes(permission);
    const tabs = [
        {
            id: 'dinein',
            label: 'Dine-in',
            href: can('record-dp') ? '/dp' : '/booking-list?type=dinein',
        },
        ...(can('manage-event-bookings')
            ? [{ id: 'event', label: 'Rekap', href: '/acara' }]
            : []),
        ...(ramadan && can('view-bookings')
            ? [{ id: 'ramadan', label: 'Ramadhan', href: '/booking-list' }]
            : []),
    ];

    if (tabs.length < 2) {
        return null;
    }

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
