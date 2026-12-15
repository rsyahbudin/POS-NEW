import { Link, usePage } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import { itemHref, type Item } from '@/components/nav-items';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/hooks/use-current-url';

export type NavSection = { title: string; icon: LucideIcon; items: Item[] };

/** Flat links on top, then section groups with uppercase labels (office redesign). */
export function NavMain({
    top,
    sections,
}: {
    top: Item[];
    sections: NavSection[];
}) {
    const { isCurrentUrl, isCurrentOrParentUrl } = useCurrentUrl();
    const { state } = useSidebar();
    const collapsed = state === 'collapsed';
    const who = usePage().props.auth.user as unknown as {
        permissions?: string[];
        roles?: string[];
    } | null;

    const link = (item: Item) => {
        const href = itemHref(item, who);

        return (
            <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                    asChild
                    isActive={
                        isCurrentUrl(href) ||
                        (item.match ?? []).some((m) => isCurrentOrParentUrl(m))
                    }
                    tooltip={{ children: item.title }}
                >
                    <Link href={href} prefetch>
                        {item.icon && <item.icon />}
                        <span>{item.title}</span>
                    </Link>
                </SidebarMenuButton>
            </SidebarMenuItem>
        );
    };

    // Icon-only sidebar: no room for group labels, so every link is shown flat.
    if (collapsed) {
        return (
            <SidebarGroup className="px-2 py-0">
                <SidebarMenu>
                    {[...top, ...sections.flatMap((s) => s.items)].map(link)}
                </SidebarMenu>
            </SidebarGroup>
        );
    }

    return (
        <>
            {top.length > 0 && (
                <SidebarGroup className="px-2 py-0">
                    <SidebarGroupLabel>Harian</SidebarGroupLabel>
                    <SidebarMenu>{top.map(link)}</SidebarMenu>
                </SidebarGroup>
            )}
            {sections.map((s) => (
                <SidebarGroup key={s.title} className="px-2 py-0">
                    <SidebarGroupLabel>{s.title}</SidebarGroupLabel>
                    <SidebarMenu>{s.items.map(link)}</SidebarMenu>
                </SidebarGroup>
            ))}
        </>
    );
}
