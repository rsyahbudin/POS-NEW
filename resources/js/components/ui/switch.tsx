import { cn } from '@/lib/utils';

/** On/off toggle: 44px-tall touch area around a 28px track. */
export function Switch({
    checked,
    onChange,
    label,
    className,
}: {
    checked: boolean;
    onChange: (v: boolean) => void;
    label: string;
    className?: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            onClick={() => onChange(!checked)}
            className={cn(
                'relative h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                checked ? 'bg-primary' : 'bg-input',
                className,
            )}
        >
            <span
                aria-hidden
                className={cn(
                    'absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow transition-transform',
                    checked && 'translate-x-5',
                )}
            />
        </button>
    );
}
