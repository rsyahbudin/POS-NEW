import { Link, usePage } from '@inertiajs/react';
import { Check, LayoutGrid } from 'lucide-react';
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
    DropdownMenuSeparator,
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
        item.href === path ||
        (item.match ?? []).some((m) => path.startsWith(m))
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
                    className="h-11 shrink-0 gap-2 rounded-[10px] px-3 text-sm font-semibold md:h-10 xl:h-11"
                    aria-label={t('Halaman')}
                >
                    <LayoutGrid className="size-5" />
                    <span className="hidden xl:inline">{t('Halaman')}</span>
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                className="max-h-[80dvh] w-72 overflow-y-auto"
            >
                <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
                    {t('Pindah halaman')}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                {pages.map((i) => {
                    const active = isHere(i, path);
                    const href = itemHref(i, who);

                    if (active) {
                        return (
                            <DropdownMenuItem
                                key={i.title}
                                className="h-12 bg-accent text-base font-semibold"
                                aria-current="page"
                                onSelect={(e) => e.preventDefault()}
                            >
                                {i.icon && (
                                    <i.icon className="mr-2 size-5 shrink-0" />
                                )}
                                <span className="flex-1">{i.title}</span>
                                <Check
                                    className="size-4 text-primary"
                                    aria-hidden
                                />
                            </DropdownMenuItem>
                        );
                    }

                    return (
                        <DropdownMenuItem
                            key={i.title}
                            asChild
                            className="h-12 text-base"
                        >
                            <Link
                                className="flex w-full cursor-pointer items-center"
                                href={href}
                                prefetch
                            >
                                {i.icon && (
                                    <i.icon className="mr-2 size-5 shrink-0" />
                                )}
                                <span className="flex-1">{i.title}</span>
                            </Link>
                        </DropdownMenuItem>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
