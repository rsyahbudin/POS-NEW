import { Link, router, usePage } from '@inertiajs/react';
import {
    Ban,
    BarChart3,
    History,
    LogOut,
    Printer,
    Volume2,
    VolumeX,
    KeyRound,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useInitials } from '@/hooks/use-initials';
import { t } from '@/lang';
import { logout } from '@/routes';

/** Who is signed in, plus account actions. Page switching lives in FloorPagesMenu. */
const ROLE_LABEL: Record<string, string> = {
    owner: 'Owner',
    manager: 'Manager',
    cashier: 'Kasir',
    waiter: 'Waiter',
    kitchen: 'Dapur',
    mod: 'MOD',
    cs: 'CS',
};

export function AccountMenu({
    muted,
    onToggleSound,
    onHistory,
    onPrinter,
    onSoldOut,
}: {
    muted?: boolean;
    onToggleSound?: () => void;
    onHistory?: () => void;
    onPrinter?: () => void;
    onSoldOut?: () => void;
}) {
    const user = usePage().props.auth.user;
    const who = user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;
    const role =
        ROLE_LABEL[(who?.roles ?? [])[0] ?? ''] ?? (who?.roles ?? [])[0];
    const canToday = (who?.permissions ?? []).includes('view-today-summary');
    const initials = useInitials();

    if (!user) {
        return null;
    }

    const hasExtras = !!(
        onHistory ||
        canToday ||
        onSoldOut ||
        onPrinter ||
        onToggleSound
    );

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0 gap-2 rounded-full pr-3 pl-1 text-sm font-semibold max-sm:size-11 max-sm:p-0 md:h-10 xl:h-11"
                    aria-label={`${t('Akun')} ${user.name}`}
                >
                    <span className="grid size-[34px] place-items-center rounded-full bg-foreground text-xs font-bold text-background">
                        {initials(user.name)}
                    </span>
                    <span className="hidden max-w-32 truncate lg:inline">
                        {user.name.split(' ')[0]}
                        {role && ` · ${role}`}
                    </span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                className="max-h-[80dvh] w-64 overflow-y-auto"
            >
                <DropdownMenuLabel className="font-normal">
                    <p className="truncate text-sm font-semibold">
                        {user.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                        {user.username}
                        {user.email ? ` · ${user.email}` : ''}
                    </p>
                </DropdownMenuLabel>
                {hasExtras && <DropdownMenuSeparator />}
                {onHistory && (
                    <DropdownMenuItem
                        className="h-11 text-base"
                        onSelect={onHistory}
                    >
                        <History className="mr-2" />
                        {t('Riwayat transaksi')}
                    </DropdownMenuItem>
                )}
                {canToday && (
                    <DropdownMenuItem asChild className="h-11 text-base">
                        <Link className="w-full cursor-pointer" href="/today">
                            <BarChart3 className="mr-2" />
                            {t('Ringkasan hari ini')}
                        </Link>
                    </DropdownMenuItem>
                )}
                {onSoldOut && (
                    <DropdownMenuItem
                        className="h-11 text-base sm:hidden"
                        onSelect={onSoldOut}
                    >
                        <Ban className="mr-2" />
                        {t('Stok & menu habis')}
                    </DropdownMenuItem>
                )}
                {onToggleSound && (
                    <DropdownMenuItem
                        className="h-11 text-base"
                        onSelect={(e) => {
                            e.preventDefault();
                            onToggleSound();
                        }}
                    >
                        {muted ? (
                            <VolumeX className="mr-2" />
                        ) : (
                            <Volume2 className="mr-2" />
                        )}
                        <span className="flex-1">
                            {muted ? t('Nyalakan bunyi') : t('Matikan bunyi')}
                        </span>
                    </DropdownMenuItem>
                )}
                {onPrinter && (
                    <DropdownMenuItem
                        className="h-11 text-base"
                        onSelect={onPrinter}
                    >
                        <Printer className="mr-2" />
                        {t('Pengaturan printer')}
                    </DropdownMenuItem>
                )}
                {(user as unknown as { has_pin?: boolean }).has_pin && (
                    <DropdownMenuItem asChild className="h-11 text-base">
                        <Link
                            className="block w-full cursor-pointer"
                            href="/pin/change"
                        >
                            <KeyRound className="mr-2" />
                            {t('Ubah PIN')}
                        </Link>
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild className="h-11 text-base">
                    <Link
                        className="block w-full cursor-pointer"
                        href={logout()}
                        as="button"
                        onClick={() => router.flushAll()}
                        data-test="logout-button"
                    >
                        <LogOut className="mr-2" />
                        {t('Keluar')}
                    </Link>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
