import { usePage } from '@inertiajs/react';

const initial = (name: string) => name.trim().charAt(0).toUpperCase() || 'P';

/** Sidebar header: the cafe's logo (or first letter) and the outlet name, with "Office" below. */
export default function AppLogo() {
    const { brand } = usePage().props;

    return (
        <>
            {brand.logo ? (
                <img
                    src={brand.logo}
                    alt=""
                    className="size-[34px] shrink-0 rounded-[10px] object-cover"
                />
            ) : (
                <div
                    aria-hidden
                    className="flex aspect-square size-[34px] items-center justify-center rounded-[10px] bg-foreground font-display text-base font-bold text-background"
                >
                    {initial(brand.name)}
                </div>
            )}
            <div className="ml-1 grid flex-1 text-left">
                <span className="truncate text-sm leading-tight font-bold">
                    {brand.name}
                </span>
                <span className="text-xs text-muted-foreground">Office</span>
            </div>
        </>
    );
}
