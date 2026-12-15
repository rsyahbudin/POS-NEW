import { Link } from '@inertiajs/react';
import type { LucideIcon } from 'lucide-react';
import {
    SidebarGroup,
    SidebarGroupLabel,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    useSidebar,
} from '@/components/ui/sidebar';
import { useCurrentUrl } from '@/hooks/use-current-url';
import type { NavItem } from '@/types';

export type NavSection = { title: string; icon: LucideIcon; items: NavItem[] };

/** Flat links on top, then section groups with uppercase labels (office redesign). */
export function NavMain({
    top,
    sections,
}: {
    top: NavItem[];
    sections: NavSection[];
}) {
    const { isCurrentUrl, isCurrentOrParentUrl } = useCurrentUrl();
    const { state } = useSidebar();
    const collapsed = state === 'collapsed';

    const link = (item: NavItem) => (
        <SidebarMenuItem key={item.title}>
            <SidebarMenuButton
                asChild
                isActive={
                    isCurrentUrl(item.href) ||
                    (item.match ?? []).some((m) => isCurrentOrParentUrl(m))
                }
                tooltip={{ children: item.title }}
            >
                <Link href={item.href} prefetch>
                    {item.icon && <item.icon />}
                    <span>{item.title}</span>
                </Link>
            </SidebarMenuButton>
        </SidebarMenuItem>
    );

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
