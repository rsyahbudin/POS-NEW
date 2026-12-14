import { usePage } from '@inertiajs/react';

import AppLogoIcon from '@/components/app-logo-icon';

export default function AppLogo() {
    const { name } = usePage().props;

    return (
        <>
            <div className="flex aspect-square size-[34px] items-center justify-center rounded-[10px] bg-foreground text-background">
                <AppLogoIcon className="size-5 fill-current text-background" />
            </div>
            <div className="ml-1 grid flex-1 text-left">
                <span className="truncate text-sm leading-tight font-bold">
                    {name}
                </span>
                <span className="text-xs text-muted-foreground">Office</span>
            </div>
        </>
    );
}
