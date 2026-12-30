import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** A titled block of a form: what belongs together sits together, so a long form reads in parts. */
export function FormGroup({
    title,
    children,
    className,
}: {
    title: string;
    children: ReactNode;
    className?: string;
}) {
    return (
        <section className="grid min-w-0 gap-3 border-t pt-4 first:border-t-0 first:pt-0">
            <h3 className="font-display text-sm font-semibold">{title}</h3>
            <div className={cn('grid min-w-0 gap-3', className)}>
                {children}
            </div>
        </section>
    );
}

/** The save button of a dialog form: stays at the bottom edge while the fields scroll. */
export function FormFooter({ children }: { children: ReactNode }) {
    return (
        <div className="sticky -bottom-6 z-10 -mx-6 -mb-2 grid gap-2 border-t bg-background px-6 pt-3 pb-4 last:-mb-6 last:pb-6">
            {children}
        </div>
    );
}

/** A titled card for one part of a full-page form. */
export function FormCard({
    title,
    children,
}: {
    title: string;
    children: ReactNode;
}) {
    return (
        <section className="grid min-w-0 content-start gap-3 rounded-[14px] border bg-card p-4">
            <h2 className="font-display font-semibold">{title}</h2>
            {children}
        </section>
    );
}

/** The save bar of a full-page form: stays in reach at the bottom of the screen. */
export function FormBar({
    summary,
    label,
    disabled,
}: {
    summary: string;
    label: string;
    disabled?: boolean;
}) {
    return (
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center justify-between gap-3 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:-mx-6 md:px-6">
            <p className="min-w-0 text-sm text-muted-foreground tabular-nums">
                {summary}
            </p>
            <Button
                type="submit"
                className="h-12 min-w-36 shrink-0"
                disabled={disabled}
            >
                {label}
            </Button>
        </div>
    );
}
