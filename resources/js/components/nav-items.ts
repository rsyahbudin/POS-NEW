import {
    BookOpenCheck,
    CalendarCheck,
    ChefHat,
    Coins,
    History,
    MessageSquare,
    FileBarChart,
    LayoutGrid,
    Monitor,
    CreditCard,
    Percent,
    RotateCcw,
    QrCode,
    Printer,
    Package,
    Settings,
    Smartphone,
    Timer,
    Truck,
    ShoppingBasket,
    Star,
    Users,
    UtensilsCrossed,
    Wrench,
    ScanFace,
} from 'lucide-react';
import type { NavSection } from '@/components/nav-main';
import type { NavItem } from '@/types';

export type Item = NavItem & {
    permission?: string | string[];
    feature?:
        | 'kds'
        | 'inventory'
        | 'schedule'
        | 'attendance'
        | 'staffing'
        | 'member';
    /**
     * When one nav entry covers several routes with different permissions,
     * pick the first href the user may open.
     */
    paths?: { href: string; permission: string | string[] }[];
};

export const top: Item[] = [
    {
        title: 'Dashboard',
        href: '/dashboard',
        icon: LayoutGrid,
        permission: 'view-sales-reports',
    },
    {
        title: 'Kasir',
        href: '/pos',
        icon: Monitor,
        permission: ['create-order', 'receive-payment'],
    },
    {
        // one entry for every kind: the team gets the whole list, floor staff the day's board
        title: 'Booking',
        href: '/bookings',
        paths: [
            { href: '/bookings', permission: 'record-dp' },
            { href: '/bookings', permission: 'manage-event-bookings' },
            { href: '/bookings', permission: 'manage-bookings' },
            { href: '/booking-list', permission: 'view-bookings' },
        ],
        match: ['/bookings', '/booking-list'],
        icon: CalendarCheck,
        permission: [
            'record-dp',
            'manage-event-bookings',
            'manage-bookings',
            'view-bookings',
        ],
    },
    {
        title: 'Dapur (KDS)',
        href: '/kds',
        icon: ChefHat,
        permission: 'update-kitchen-status',
        feature: 'kds',
    },
    {
        title: 'Shift & Kas',
        href: '/shift',
        icon: Coins,
        permission: [
            'open-close-shift',
            'manage-shifts-any',
            'view-own-shift-recap',
            'write-shift-notes',
        ],
    },
    {
        title: 'Absensi',
        href: '/staff',
        icon: ScanFace,
        permission: [
            'view-own-attendance',
            'use-attendance-kiosk',
            'view-schedule',
            'manage-attendance',
            'enroll-faces',
            'approve-longshift',
            'approve-attendance',
        ],
        feature: 'staffing',
        match: ['/schedule', '/attendance', '/longshift'],
    },
    {
        title: 'Stok',
        href: '/stock',
        icon: Package,
        permission: [
            'view-stock',
            'count-stock',
            'record-purchase',
            'record-waste',
        ],
        match: ['/stock'],
        paths: [
            { href: '/stock', permission: 'view-stock' },
            { href: '/stock/count', permission: 'count-stock' },
            { href: '/stock/purchase', permission: 'record-purchase' },
            { href: '/stock/waste', permission: 'record-waste' },
        ],
    },
    {
        title: 'Stasiun Cetak',
        href: '/print-station',
        icon: Printer,
        permission: 'use-print-station',
    },
];

export const sections: (Omit<NavSection, 'items'> & { items: Item[] })[] = [
    {
        title: 'Menu, Stok & Aset',
        icon: UtensilsCrossed,
        items: [
            {
                title: 'Menu',
                href: '/admin/menu',
                icon: UtensilsCrossed,
                permission: 'manage-menu',
            },
            {
                title: 'Stok & Resep',
                href: '/admin/inventory',
                icon: Package,
                permission: 'manage-inventory',
                match: ['/admin/inventory', '/admin/recipes'],
            },
            {
                title: 'Diskon & Promo',
                href: '/admin/discounts',
                icon: Percent,
                permission: 'manage-discount-presets',
            },
            {
                title: 'Member',
                href: '/admin/members',
                icon: Star,
                permission: 'view-members',
                feature: 'member',
            },
            {
                title: 'Booking Ramadhan',
                href: '/admin/bookings',
                icon: CalendarCheck,
                permission: 'manage-bookings',
            },
            {
                title: 'Pemasok',
                href: '/admin/suppliers',
                icon: Truck,
                permission: 'manage-suppliers',
            },
            {
                title: 'Aset & Alat',
                href: '/assets',
                icon: Wrench,
                permission: 'view-assets',
            },
            {
                title: 'Meja & QR',
                href: '/admin/tables',
                icon: QrCode,
                permission: 'manage-tables',
            },
        ],
    },
    {
        title: 'Laporan',
        icon: FileBarChart,
        items: [
            {
                title: 'Laporan Penjualan',
                href: '/admin/reports/sales',
                icon: FileBarChart,
                permission: ['view-sales-reports', 'view-margin-report'],
                match: [
                    '/admin/reports/sales',
                    '/admin/reports/margin',
                    '/admin/reports/adjustments',
                    '/admin/reports/tax',
                ],
                paths: [
                    {
                        href: '/admin/reports/sales',
                        permission: 'view-sales-reports',
                    },
                    {
                        href: '/admin/reports/margin',
                        permission: 'view-margin-report',
                    },
                    {
                        href: '/admin/reports/adjustments',
                        permission: 'view-sales-reports',
                    },
                ],
            },
            {
                title: 'Kinerja Dapur',
                href: '/admin/reports/kitchen',
                icon: Timer,
                permission: 'view-kitchen-report',
                feature: 'kds',
            },
            {
                title: 'Laporan Stok',
                href: '/admin/reports/purchases',
                icon: ShoppingBasket,
                permission: ['view-purchase-report', 'view-waste-report'],
                match: ['/admin/reports/purchases', '/admin/reports/waste'],
                paths: [
                    {
                        href: '/admin/reports/purchases',
                        permission: 'view-purchase-report',
                    },
                    {
                        href: '/admin/reports/waste',
                        permission: 'view-waste-report',
                    },
                ],
            },
            {
                title: 'Pembayaran Online',
                href: '/admin/online-payments',
                icon: Smartphone,
                permission: 'manage-online-payments',
            },
            {
                title: 'Kritik & Saran',
                href: '/admin/feedback',
                icon: MessageSquare,
                permission: 'view-feedback',
            },
            {
                title: 'Jejak Aktivitas',
                href: '/admin/activity',
                icon: History,
                permission: 'view-activity-log',
            },
        ],
    },
    {
        title: 'Keuangan',
        icon: BookOpenCheck,
        items: [
            {
                title: 'Pengeluaran',
                href: '/admin/spending',
                icon: ShoppingBasket,
                permission: [
                    'input-expense',
                    'manage-fixed-expenses',
                    'view-cash-ledger',
                ],
                match: [
                    '/admin/expenses',
                    '/admin/fixed-expenses',
                    '/admin/cash-ledger',
                ],
            },
            {
                title: 'Pembayaran & Pajak',
                href: '/admin/payment-settings',
                icon: CreditCard,
                permission: 'manage-pricing',
            },
            {
                title: 'Akuntansi',
                href: '/admin/accounting',
                icon: BookOpenCheck,
                permission: 'view-accounting',
            },
            {
                title: 'Laporan Harian',
                href: '/admin/day-close',
                icon: CalendarCheck,
                permission: 'manage-shifts-any',
            },
        ],
    },
    {
        title: 'Pengaturan',
        icon: Settings,
        items: [
            {
                title: 'Pengaturan',
                href: '/admin/settings',
                icon: Settings,
                permission: ['manage-settings', 'manage-printers'],
                match: ['/admin/settings', '/admin/printers'],
                paths: [
                    { href: '/admin/settings', permission: 'manage-settings' },
                    { href: '/admin/printers', permission: 'manage-printers' },
                ],
            },
            {
                title: 'User & Akses',
                href: '/admin/users',
                icon: Users,
                permission: ['manage-users', 'manage-roles'],
                match: ['/admin/users', '/admin/roles'],
                paths: [
                    { href: '/admin/users', permission: 'manage-users' },
                    { href: '/admin/roles', permission: 'manage-roles' },
                ],
            },
            {
                title: 'Reset Data',
                href: '/admin/reset-data',
                icon: RotateCcw,
                permission: 'reset-data',
            },
        ],
    },
];

type Who = { permissions?: string[]; roles?: string[] } | null | undefined;
type Features =
    | {
          kds: boolean;
          inventory: boolean;
          schedule: boolean;
          attendance: boolean;
          staffing: boolean;
          member?: boolean;
      }
    | undefined;

function hasPerm(user: Who, p?: string | string[]): boolean {
    if (!p) {
        return true;
    }
    if (user?.roles?.includes('owner')) {
        return true;
    }

    return [p].flat().some((x) => user?.permissions?.includes(x));
}

/** Whether this person may see the item: permission and, when the item depends on one, its feature switched on. */
export function canSee(user: Who, features: Features, i: Item): boolean {
    return (
        hasPerm(user, i.permission) && (!i.feature || !!features?.[i.feature])
    );
}

/** Href for a nav entry — first allowed path when several routes share one label. */
export function itemHref(item: Item, user: Who): string {
    if (!item.paths?.length) {
        return typeof item.href === 'string' ? item.href : String(item.href);
    }
    for (const p of item.paths) {
        if (hasPerm(user, p.permission)) {
            return p.href;
        }
    }

    return typeof item.href === 'string' ? item.href : String(item.href);
}
