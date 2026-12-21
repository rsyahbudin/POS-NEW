import { Link, usePage } from '@inertiajs/react';
import { LayoutGrid } from 'lucide-react';
import {
    canSee,
    itemHref,
    sections,
    top,
    type Item,
} from '@/components/nav-items';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lang';

type Features = {
    kds: boolean;
    inventory: boolean;
    schedule: boolean;
    attendance: boolean;
    staffing: boolean;
};

function isHere(item: Item, path: string): boolean {
    return (
        item.href === path || (item.match ?? []).some((m) => path.startsWith(m))
    );
}

/** Pages a floor person may open — list stays the same on every screen; the active one is marked. */
export function useFloorPages(): { pages: Item[]; path: string } {
    const page = usePage();
    const who = page.props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;
    const features = page.props.features as Features | undefined;
    const path = page.url.split('?')[0];
    const pages = [...top, ...sections.flatMap((s) => s.items)].filter((i) =>
        canSee(who, features, i),
    );

    return { pages, path };
}

/**
 * Dedicated way to switch floor pages (Kasir, Shift, Stok, Absensi…). Kept out of the
 * account menu so leaving a screen is not buried under the avatar, and the list does
 * not change just because the current page is open.
 */
export function FloorPagesMenu() {
    const { pages, path } = useFloorPages();
    // Same grouping as the office sidebar, so the two menus read alike.
    const groups = [
        { title: 'Harian', items: top },
        ...sections.map((s) => ({ title: s.title, items: s.items })),
    ]
        .map((g) => ({
            title: g.title,
            items: g.items.filter((i) => pages.includes(i)),
        }))
        .filter((g) => g.items.length > 0);
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;

    if (pages.length === 0) {
        return null;
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="outline"
                    className="h-11 shrink-0 gap-2 rounded-[10px] px-3 text-sm font-semibold"
                    aria-label={t('Pindah halaman')}
                >
                    <LayoutGrid className="size-5" />
                    <span className="hidden md:inline">{t('Menu')}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                className="max-h-[85dvh] w-[min(22rem,calc(100vw-1.5rem))] overflow-y-auto p-2.5 sm:w-[min(34rem,calc(100vw-1.5rem))]"
            >
                {groups.map((g) => (
                    <div key={g.title} className="pb-2">
                        <DropdownMenuLabel className="px-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                            {g.title}
                        </DropdownMenuLabel>
                        <div className="grid grid-cols-3 gap-2 pt-1.5 sm:grid-cols-4">
                            {g.items.map((i) => {
                                const active = isHere(i, path);
                                const tile =
                                    'flex min-h-[5.5rem] flex-col items-center justify-center gap-2 rounded-xl border px-1.5 py-2.5 text-center text-[13px] font-semibold leading-snug break-words';

                                if (active) {
                                    return (
                                        <DropdownMenuItem
                                            key={i.title}
                                            className={`${tile} border-primary bg-accent text-primary`}
                                            aria-current="page"
                                            onSelect={(e) => e.preventDefault()}
                                        >
                                            {i.icon && (
                                                <i.icon className="size-6" />
                                            )}
                                            {i.title}
                                        </DropdownMenuItem>
                                    );
                                }

                                return (
                                    <DropdownMenuItem
                                        key={i.title}
                                        asChild
                                        className={tile}
                                    >
                                        <Link
                                            className="cursor-pointer"
                                            href={itemHref(i, who)}
                                            prefetch
                                        >
                                            {i.icon && (
                                                <i.icon className="size-6" />
                                            )}
                                            {i.title}
                                        </Link>
                                    </DropdownMenuItem>
                                );
                            })}
                        </div>
                    </div>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
