import { useSyncExternalStore } from 'react';

const MOBILE_BREAKPOINT = 768;
/** The back-office sidebar becomes a drawer below this width, so tablets keep the full width for tables. */
const SIDEBAR_BREAKPOINT = 1024;

const mql =
    typeof window === 'undefined'
        ? undefined
        : window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`);

function mediaQueryListener(callback: (event: MediaQueryListEvent) => void) {
    if (!mql) {
        return () => {};
    }

    mql.addEventListener('change', callback);

    return () => {
        mql.removeEventListener('change', callback);
    };
}

function isSmallerThanBreakpoint(): boolean {
    return mql?.matches ?? false;
}

function getServerSnapshot(): boolean {
    return false;
}

export function useIsMobile(): boolean {
    return useSyncExternalStore(
        mediaQueryListener,
        isSmallerThanBreakpoint,
        getServerSnapshot,
    );
}

const sidebarMql =
    typeof window === 'undefined'
        ? undefined
        : window.matchMedia(`(max-width: ${SIDEBAR_BREAKPOINT - 1}px)`);

export function useIsCompactShell(): boolean {
    return useSyncExternalStore(
        (callback) => {
            sidebarMql?.addEventListener('change', callback);

            return () => sidebarMql?.removeEventListener('change', callback);
        },
        () => sidebarMql?.matches ?? false,
        () => false,
    );
}
