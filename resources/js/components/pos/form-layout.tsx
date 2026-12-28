import type { ReactNode } from 'react';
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
