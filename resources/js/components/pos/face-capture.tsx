import { useEffect, useRef, useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { averageFace, useFaceCamera } from '@/lib/face';

const STEPS = [
    'Hadap lurus ke kamera',
    'Tengok sedikit ke kiri',
    'Tengok sedikit ke kanan',
    'Hadap lurus lagi',
];

/** Frames averaged into one sample. */
const FRAMES = 3;

export function FaceCapture({
    person,
    onDone,
    onClose,
}: {
    person: { id: number; name: string };
    onDone: (samples: number[][]) => void;
    onClose: () => void;
}) {
    const { video, state, error, look, retry } = useFaceCamera();
    const [consent, setConsent] = useState(false);
    const [running, setRunning] = useState(false);
    const [taken, setTaken] = useState<number[][]>([]);
    const [hint, setHint] = useState('');
    const samples = useRef<number[][]>([]);

    useEffect(() => {
        if (!running) {
            return;
        }
        let alive = true;
        let last = 0;
        let frames: number[][] = [];
        // the side of the first turn: the next one must go the other way
        let side = 0;
        const tick = async () => {
            if (!alive) {
                return;
            }
            const seen = await look().catch(() => null);
            const step = samples.current.length;
            const posed =
                seen &&
                (step === 1
                    ? Math.abs(seen.turn) > 0.08
                    : step === 2
                      ? seen.turn * side < 0 && Math.abs(seen.turn) > 0.08
                      : Math.abs(seen.turn) < 0.15);
            if (!seen) {
                frames = [];
                setHint('Wajah tidak terlihat');
            } else if (seen.problem) {
                frames = [];
                setHint(seen.problem);
            } else if (!posed) {
                frames = [];
                setHint(STEPS[step]);
            } else if (
                Date.now() - last > 700 &&
                frames.push(seen.descriptor) >= FRAMES
            ) {
                last = Date.now();
                side = step === 1 ? Math.sign(seen.turn) : side;
                samples.current = [...samples.current, averageFace(frames)];
                frames = [];
                setTaken(samples.current);
                setHint('');
                if (samples.current.length >= STEPS.length) {
                    alive = false;
                    setRunning(false);
                    onDone(samples.current);

                    return;
                }
            }
            setTimeout(tick, 80);
        };
        void tick();

        return () => {
            alive = false;
        };
    }, [running, look, onDone]);

    return (
        <Modal open onClose={onClose} title={`Daftarkan wajah ${person.name}`}>
            <div className="relative overflow-hidden rounded-xl border bg-black">
                <video
                    ref={video}
                    className="aspect-[4/3] w-full -scale-x-100 object-cover"
                    autoPlay
                    playsInline
                    muted
                />
                {state === 'loading' && (
                    <p className="absolute inset-0 grid place-items-center text-sm text-white">
                        Menyiapkan kamera…
                    </p>
                )}
                {state === 'error' && (
                    <div className="absolute inset-0 grid content-center justify-items-center gap-2 overflow-y-auto p-4 text-center text-sm text-white">
                        <p>{error}</p>
                        <Button
                            type="button"
                            variant="secondary"
                            className="h-11"
                            onClick={retry}
                        >
                            Coba lagi
                        </Button>
                    </div>
                )}
            </div>
            {!running && taken.length === 0 && (
                <>
                    <label className="flex items-start gap-2 text-sm">
                        <input
                            type="checkbox"
                            className="mt-1"
                            checked={consent}
                            onChange={(e) => setConsent(e.target.checked)}
                        />
                        <span>
                            {person.name} setuju wajahnya dipakai untuk absensi.
                            Yang disimpan hanya deretan angka dari wajah, bukan
                            foto, dan bisa dihapus kapan saja.
                        </span>
                    </label>
                    <Button
                        className="h-12"
                        disabled={!consent || state !== 'ready'}
                        onClick={() => {
                            samples.current = [];
                            setHint('Membaca wajah, tahan sebentar');
                            setRunning(true);
                        }}
                    >
                        {state === 'ready' ? 'Mulai' : 'Menyiapkan…'}
                    </Button>
                </>
            )}
            {(running || taken.length > 0) && (
                <div className="grid gap-1 text-center">
                    <p className="text-lg font-medium">
                        {STEPS[Math.min(taken.length, STEPS.length - 1)]}
                    </p>
                    <p className="text-sm text-muted-foreground">
                        {taken.length} dari {STEPS.length}
                        {hint && ` · ${hint}`}
                    </p>
                </div>
            )}
        </Modal>
    );
}
