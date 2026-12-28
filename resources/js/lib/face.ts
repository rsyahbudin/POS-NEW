import { useCallback, useEffect, useRef, useState } from 'react';

type FaceApi = typeof import('@vladmandic/face-api');

let loading: Promise<FaceApi> | null = null;

/** Loads the face model once (a few MB, only on the attendance pages). */
export function loadFaceApi(): Promise<FaceApi> {
    loading ??= (async () => {
        const faceapi = await import('@vladmandic/face-api');
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri('/models/face'),
            faceapi.nets.faceLandmark68TinyNet.loadFromUri('/models/face'),
            faceapi.nets.faceRecognitionNet.loadFromUri('/models/face'),
        ]);

        return faceapi;
    })().catch((e) => {
        loading = null;
        throw e;
    });

    return loading;
}

export type Look = { descriptor: number[]; size: number };

function cameraError(e: unknown): string {
    const name = e instanceof DOMException ? e.name : '';

    if (name === 'NotAllowedError' || name === 'SecurityError') {
        return 'Izin kamera ditolak. iPhone/iPad: Pengaturan › Safari › Kamera › Izinkan. Android: ikon gembok di alamat › Izin › Kamera.';
    }

    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        return 'Kamera depan tidak ditemukan di perangkat ini.';
    }

    if (name === 'NotReadableError' || name === 'AbortError') {
        return 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.';
    }

    return e instanceof Error
        ? e.message
        : 'Kamera atau model wajah gagal dimuat.';
}

/** The camera stream and the model, ready when `state` is 'ready'. `look()` returns the face seen right now, if any. */
export function useFaceCamera() {
    const video = useRef<HTMLVideoElement>(null);
    const api = useRef<FaceApi | null>(null);
    const [state, setState] = useState<'loading' | 'ready' | 'error'>(
        'loading',
    );
    const [error, setError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const retry = useCallback(() => setAttempt((n) => n + 1), []);

    useEffect(() => {
        let stream: MediaStream | null = null;
        let stopped = false;
        // read late: inside a dialog the <video> mounts after this effect has started
        let element: HTMLVideoElement | null = null;
        setState('loading');

        const play = () => {
            // iOS in low power mode refuses autoplay: the next tap starts the preview
            void element
                ?.play()
                .catch(() =>
                    window.addEventListener(
                        'pointerdown',
                        () => void element?.play().catch(() => undefined),
                        { once: true },
                    ),
                );
        };

        // phones and tablets cut the camera while the screen is off or another app is in front
        const onVisible = () => {
            if (document.hidden || !stream) {
                return;
            }

            if (stream.getTracks().some((t) => t.readyState === 'ended')) {
                retry();
            } else {
                play();
            }
        };

        void (async () => {
            try {
                if (!navigator.mediaDevices?.getUserMedia) {
                    throw new Error(
                        'Kamera tidak tersedia. Buka lewat https di Safari atau Chrome, bukan dari dalam aplikasi lain.',
                    );
                }
                const [faceapi, media] = await Promise.all([
                    loadFaceApi(),
                    navigator.mediaDevices.getUserMedia({
                        video: {
                            facingMode: 'user',
                            width: { ideal: 640 },
                            height: { ideal: 480 },
                        },
                        audio: false,
                    }),
                ]);
                stream = media;
                if (stopped) {
                    media.getTracks().forEach((t) => t.stop());

                    return;
                }
                api.current = faceapi;
                element = video.current;
                if (element) {
                    element.srcObject = media;
                    play();
                }
                setState('ready');
            } catch (e) {
                setError(cameraError(e));
                setState('error');
            }
        })();

        document.addEventListener('visibilitychange', onVisible);

        return () => {
            stopped = true;
            document.removeEventListener('visibilitychange', onVisible);
            stream?.getTracks().forEach((t) => t.stop());
        };
    }, [attempt, retry]);

    const look = useCallback(async (): Promise<Look | null> => {
        const faceapi = api.current;
        const el = video.current;
        if (!faceapi || !el || el.readyState < 2) {
            return null;
        }
        const hit = await faceapi
            .detectSingleFace(
                el,
                new faceapi.TinyFaceDetectorOptions({
                    inputSize: 320,
                    scoreThreshold: 0.6,
                }),
            )
            .withFaceLandmarks(true)
            .withFaceDescriptor();
        if (!hit) {
            return null;
        }

        return {
            descriptor: Array.from(hit.descriptor),
            size: hit.detection.box.width / el.videoWidth,
        };
    }, []);

    return { video, state, error, look, retry };
}

/** A face far from the camera gives a poor match: ask the person to come closer. */
export const MIN_FACE_SIZE = 0.22;
