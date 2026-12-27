import { Link, usePage } from '@inertiajs/react';
import { canSee, type Item } from '@/components/nav-items';
import { cn } from '@/lib/utils';

type Tab = {
    href: string;
    label: string;
    permission?: string | string[];
};

type Features = {
    kds: boolean;
    inventory: boolean;
    schedule: boolean;
    attendance: boolean;
    staffing: boolean;
};

/** Horizontal tabs that switch between sibling pages under one sidebar entry. */
export function SubNav({
    tabs,
    className,
}: {
    tabs: Tab[];
    className?: string;
}) {
    const page = usePage();
    const who = page.props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;
    const features = page.props.features as Features | undefined;
    const path = page.url.split('?')[0];
    const visible = tabs.filter((t) =>
        canSee(who, features, {
            title: t.label,
            href: t.href,
            permission: t.permission,
        } as Item),
    );

    if (visible.length <= 1) {
        return null;
    }

    return (
        <nav
            role="tablist"
            aria-label="Bagian halaman"
            className={cn(
                '-mb-1 flex [scrollbar-width:none] gap-1 overflow-x-auto border-b',
                className,
            )}
        >
            {visible.map((t) => {
                // "/stock" must not stay lit on "/stock/count": the longest tab that matches wins
                const active =
                    (path === t.href || path.startsWith(`${t.href}/`)) &&
                    !visible.some(
                        (o) =>
                            o.href.length > t.href.length &&
                            (path === o.href || path.startsWith(`${o.href}/`)),
                    );

                return (
                    <Link
                        key={t.href}
                        href={t.href}
                        prefetch
                        role="tab"
                        aria-selected={active}
                        className={cn(
                            '-mb-px h-11 shrink-0 border-b-2 px-3.5 text-sm font-medium transition-colors',
                            active
                                ? 'border-primary text-foreground'
                                : 'border-transparent text-muted-foreground hover:text-foreground',
                        )}
                    >
                        {t.label}
                    </Link>
                );
            })}
        </nav>
    );
}

export const stockFloorTabs: Tab[] = [
    { href: '/stock', label: 'Daftar', permission: 'view-stock' },
    { href: '/stock/count', label: 'Opname', permission: 'count-stock' },
    {
        href: '/stock/purchase',
        label: 'Belanja',
        permission: 'record-purchase',
    },
    { href: '/stock/waste', label: 'Waste', permission: 'record-waste' },
];

export const salesReportTabs: Tab[] = [
    {
        href: '/admin/reports/sales',
        label: 'Penjualan',
        permission: 'view-sales-reports',
    },
    {
        href: '/admin/reports/margin',
        label: 'Margin & HPP',
        permission: 'view-margin-report',
    },
    {
        href: '/admin/reports/adjustments',
        label: 'Diskon / Void / Refund',
        permission: 'view-sales-reports',
    },
    {
        href: '/admin/reports/tax',
        label: 'Rekap PB1 & Online',
        permission: 'view-sales-reports',
    },
];

export const stockReportTabs: Tab[] = [
    {
        href: '/admin/reports/purchases',
        label: 'Belanja',
        permission: 'view-purchase-report',
    },
    {
        href: '/admin/reports/waste',
        label: 'Waste',
        permission: 'view-waste-report',
    },
];

export const inventoryOfficeTabs: Tab[] = [
    {
        href: '/admin/inventory',
        label: 'Bahan',
        permission: 'manage-inventory',
    },
    {
        href: '/admin/recipes',
        label: 'Resep & HPP',
        permission: 'manage-inventory',
    },
];

export const settingsTabs: Tab[] = [
    {
        href: '/admin/settings',
        label: 'Umum',
        permission: 'manage-settings',
    },
    {
        href: '/admin/printers',
        label: 'Printer',
        permission: 'manage-printers',
    },
];

export const accessTabs: Tab[] = [
    { href: '/admin/users', label: 'User', permission: 'manage-users' },
    {
        href: '/admin/roles',
        label: 'Peran & Akses',
        permission: 'manage-roles',
    },
];
