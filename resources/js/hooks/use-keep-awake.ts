import { useEffect } from 'react';

type WakeLockSentinel = {
    released?: boolean;
    release: () => Promise<void>;
    addEventListener?: (type: 'release', listener: () => void) => void;
};

/**
 * Keeps the screen on while a staff page is in front, so the tablet does not lock
 * itself and miss an order. Wake Lock is used when the browser allows it.
 * On plain HTTP the browser hides that API, so a muted looping video is the fallback.
 * Both stop when the tab is hidden; they start again as soon as the page is visible.
 */
export function useKeepAwake(enabled = true) {
    useEffect(() => {
        if (!enabled) {
            return;
        }

        let lock: WakeLockSentinel | null = null;
        let video: HTMLVideoElement | null = null;
        let stopped = false;
        const nav = navigator as Navigator & {
            wakeLock?: {
                request: (type: 'screen') => Promise<WakeLockSentinel>;
            };
        };

        const held = () =>
            (!!lock && !lock.released) || (!!video && !video.paused);

        const mark = () => {
            if (!stopped && !document.hidden && held()) {
                document.documentElement.dataset.awake = '1';
            } else {
                delete document.documentElement.dataset.awake;
            }
        };

        const ensureVideo = () => {
            if (video) {
                return video;
            }

            video = document.createElement('video');
            video.dataset.keepAwake = '1';
            video.muted = true;
            video.defaultMuted = true;
            video.loop = true;
            video.playsInline = true;
            video.setAttribute('playsinline', '');
            video.setAttribute('webkit-playsinline', 'true');
            video.setAttribute('aria-hidden', 'true');
            video.src = '/keep-awake.mp4';
            video.style.cssText =
                'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
            video.addEventListener('play', mark);
            video.addEventListener('pause', mark);
            document.body.appendChild(video);

            return video;
        };

        const playVideo = async () => {
            if (stopped || document.hidden) {
                return;
            }

            const el = ensureVideo();

            try {
                await el.play();
            } catch {
                // Some browsers start the fallback only after a tap.
            }

            mark();
        };

        const acquire = async () => {
            if (stopped || document.hidden) {
                return;
            }

            if (lock && !lock.released) {
                mark();

                return;
            }

            if (nav.wakeLock) {
                try {
                    const next = await nav.wakeLock.request('screen');

                    if (stopped) {
                        await next.release();

                        return;
                    }

                    lock = next;
                    next.addEventListener?.('release', () => {
                        if (lock === next) {
                            lock = null;
                        }

                        if (!stopped && !document.hidden) {
                            void acquire();
                        } else {
                            mark();
                        }
                    });

                    if (!next.released) {
                        mark();

                        return;
                    }
                } catch {
                    lock = null;
                }
            }

            await playVideo();
        };

        const onVisible = () => {
            if (document.hidden) {
                video?.pause();
                mark();

                return;
            }

            void acquire();
        };

        const onGesture = () => {
            void acquire();
        };

        void acquire();
        document.addEventListener('visibilitychange', onVisible);
        window.addEventListener('pointerdown', onGesture, { passive: true });
        window.addEventListener('keydown', onGesture);

        return () => {
            stopped = true;
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('pointerdown', onGesture);
            window.removeEventListener('keydown', onGesture);
            delete document.documentElement.dataset.awake;
            void lock?.release();
            lock = null;

            if (video) {
                video.pause();
                video.remove();
                video = null;
            }
        };
    }, [enabled]);
}
