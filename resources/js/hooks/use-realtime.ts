import { useEffect, useRef, useState } from 'react';
import { usePage } from '@inertiajs/react';
import { getEcho } from '@/lib/echo';
import type { RealtimeConfig } from '@/lib/echo';

type Subscription = { channel: string; private?: boolean; events: string[] };

/**
 * Subscribes to Reverb channels and calls `onEvent` for every event. When the
 * socket is down it polls `refresh` every 10 s and reports `online = false`
 * (PRD 7.5: "Offline" indicator + polling fallback). A channel the server refuses to subscribe the user to (the
 * socket is up but no event will ever arrive) counts as down too, so that screen keeps polling instead of going silent.
 * `safetyPollMs` adds a slow refresh even while everything looks fine, for screens where a missed event costs a guest waiting.
 */
export function useRealtime(
    subs: Subscription[],
    onEvent: (event: string, payload: unknown) => void,
    refresh: () => void,
    options: { safetyPollMs?: number } = {},
) {
    const cfg = usePage().props.realtime as RealtimeConfig | null;
    // the socket outlives a screen: coming back to it, it is usually connected already and no event will announce that
    const [online, setOnline] = useState(
        () => getEcho(cfg)?.connector.pusher.connection.state === 'connected',
    );
    const handler = useRef(onEvent);
    const refreshRef = useRef(refresh);
    const key = JSON.stringify(subs);

    useEffect(() => {
        handler.current = onEvent;
        refreshRef.current = refresh;
    });

    useEffect(() => {
        const echo = getEcho(cfg);
        let socketUp = false;
        let refused = false;
        const live = () => socketUp && !refused;
        const timer = window.setInterval(() => {
            if (!live()) {
                refreshRef.current();
            }
        }, 10000);
        const safety = options.safetyPollMs
            ? window.setInterval(
                  () => refreshRef.current(),
                  options.safetyPollMs,
              )
            : null;
        const stop = () => {
            window.clearInterval(timer);

            if (safety !== null) {
                window.clearInterval(safety);
            }
        };

        if (!echo) {
            return stop;
        }

        const conn = echo.connector.pusher.connection;
        const onState = (state: { current: string }) => {
            socketUp = state.current === 'connected';
            setOnline(live());

            if (socketUp) {
                refreshRef.current();
            }
        };
        conn.bind('state_change', onState);
        socketUp = conn.state === 'connected';
        setOnline(live());

        const channels = (JSON.parse(key) as Subscription[]).map((s) => {
            const ch =
                s.private === false
                    ? echo.channel(s.channel)
                    : echo.private(s.channel);

            ch.error(() => {
                refused = true;
                setOnline(false);
                refreshRef.current();
            });

            for (const ev of s.events) {
                ch.listen(`.${ev}`, (payload: unknown) =>
                    handler.current(ev, payload),
                );
            }

            return s;
        });

        return () => {
            stop();
            conn.unbind('state_change', onState);
            channels.forEach((s) => echo.leave(s.channel));
        };
    }, [key, cfg?.key, cfg?.host, cfg?.port, cfg?.scheme]);

    return { online };
}
