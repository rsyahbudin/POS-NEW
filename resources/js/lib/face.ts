import { useCallback, useEffect, useRef, useState } from 'react';

type FaceApi = typeof import('@vladmandic/face-api');

let loading: Promise<FaceApi> | null = null;

/** Loads the face model once (a few MB, only on the attendance pages). */
export function loadFaceApi(): Promise<FaceApi> {
    loading ??= (async () => {
        const faceapi = await import('@vladmandic/face-api');
        await Promise.all([
            faceapi.nets.tinyFaceDetector.loadFromUri('/models/face'),
            faceapi.nets.faceLandmark68Net.loadFromUri('/models/face'),
            faceapi.nets.faceRecognitionNet.loadFromUri('/models/face'),
        ]);
        await warmUp(faceapi);

        return faceapi;
    })().catch((e) => {
        loading = null;
        throw e;
    });

    return loading;
}

/** Width the detector works at: smaller is faster, and a face at the camera is large enough for 320. */
const INPUT_SIZE = 320;

/**
 * The first run of each model prepares the graphics chip and can freeze the screen for seconds. Run them once on an
 * empty picture, while the screen still says it is preparing.
 */
async function warmUp(faceapi: FaceApi): Promise<void> {
    const blank = document.createElement('canvas');
    blank.width = blank.height = INPUT_SIZE;
    await faceapi.detectSingleFace(
        blank,
        new faceapi.TinyFaceDetectorOptions({ inputSize: INPUT_SIZE }),
    );
    await faceapi.nets.faceLandmark68Net.detectLandmarks(blank);
    await faceapi.nets.faceRecognitionNet.computeFaceDescriptor(blank);
}

export type Look = {
    descriptor: number[];
    size: number;
    /** How far the head is turned: 0 is straight ahead, the sign tells which side. */
    turn: number;
    /** Set: this frame is not good enough to use, and this tells the person why. */
    problem: string | null;
};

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
                    inputSize: INPUT_SIZE,
                    scoreThreshold: 0.5,
                }),
            )
            .withFaceLandmarks()
            .withFaceDescriptor();
        if (!hit) {
            return null;
        }

        const size = hit.detection.box.width / el.videoWidth;
        const points = hit.landmarks.positions;
        const middle = (from: number, to: number) =>
            points.slice(from, to).reduce((sum, p) => sum + p.x, 0) /
            (to - from);
        const left = middle(36, 42);
        const right = middle(42, 48);
        const turn = (points[30].x - (left + right) / 2) / (right - left || 1);

        return {
            descriptor: Array.from(hit.descriptor),
            size,
            turn,
            problem:
                size < MIN_FACE_SIZE
                    ? 'Dekatkan wajah ke kamera'
                    : hit.detection.score < 0.7
                      ? 'Kurang jelas: cari tempat terang, buka masker'
                      : null,
        };
    }, []);

    return { video, state, error, look, retry };
}

/** A face far from the camera gives a poor match: ask the person to come closer. */
export const MIN_FACE_SIZE = 0.22;

/** The average of several frames of one face: steadier than any single frame. */
export function averageFace(frames: number[][]): number[] {
    return frames[0].map(
        (_, i) =>
            frames.reduce((sum, frame) => sum + frame[i], 0) / frames.length,
    );
}
