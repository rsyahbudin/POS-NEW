import { Camera, Images, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Long side of an uploaded receipt photo: legible text, a few hundred KB instead of a 6 MB phone original. */
const MAX_SIDE = 1600;
const MAX_BYTES = 15 * 1024 * 1024;

const kb = (bytes: number) =>
    bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** Downscale a camera photo in the browser so it uploads fast on mobile data. Falls back to the original on any error. */
async function shrink(file: File): Promise<File> {
    try {
        const bitmap = await createImageBitmap(file, {
            imageOrientation: 'from-image',
        });
        const scale = Math.min(
            1,
            MAX_SIDE / Math.max(bitmap.width, bitmap.height),
        );

        if (scale === 1 && file.size < 1.5 * 1024 * 1024) {
            bitmap.close();

            return file;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(bitmap.width * scale);
        canvas.height = Math.round(bitmap.height * scale);
        canvas
            .getContext('2d')
            ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        bitmap.close();

        const blob = await new Promise<Blob | null>((res) =>
            canvas.toBlob(res, 'image/jpeg', 0.82),
        );

        if (!blob || blob.size >= file.size) {
            return file;
        }

        return new File([blob], 'nota.jpg', { type: 'image/jpeg' });
    } catch {
        return file;
    }
}

/**
 * Receipt photo taken with the phone: one big button opens the camera (rear lens), a second picks from the gallery.
 * The photo is shrunk before upload and shown as a thumbnail with Retake / Remove. No pixel sizes or limits to read.
 */
export function ReceiptPhoto({
    file,
    onChange,
    disabled,
    className,
}: {
    file: File | null;
    onChange: (file: File | null) => void;
    disabled?: boolean;
    className?: string;
}) {
    const cameraId = useId();
    const galleryId = useId();
    const [url, setUrl] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!file) {
            setUrl(null);

            return;
        }

        const u = URL.createObjectURL(file);
        setUrl(u);

        return () => URL.revokeObjectURL(u);
    }, [file]);

    const take = async (picked: File | null) => {
        setError(null);

        if (!picked) {
            return;
        }

        if (!picked.type.startsWith('image/')) {
            setError('Pilih file gambar.');

            return;
        }

        setBusy(true);
        const small = await shrink(picked);
        setBusy(false);

        if (small.size > MAX_BYTES) {
            setError(`Foto ${kb(small.size)} terlalu besar. Coba foto ulang.`);

            return;
        }

        onChange(small);
    };

    const input = (id: string, capture: boolean) => (
        <input
            id={id}
            type="file"
            accept="image/*"
            {...(capture ? { capture: 'environment' as const } : {})}
            className="sr-only"
            disabled={disabled || busy}
            onChange={(e) => {
                void take(e.target.files?.[0] ?? null);
                e.target.value = '';
            }}
        />
    );

    return (
        <div className={cn('grid gap-2', className)}>
            {file && url ? (
                <div className="flex items-center gap-3 rounded-xl border bg-muted/40 p-2">
                    <img
                        src={url}
                        alt="Foto nota"
                        className="size-20 shrink-0 rounded-lg object-cover"
                    />
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">Foto nota siap</p>
                        <p className="text-xs text-muted-foreground">
                            {kb(file.size)}
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="h-10"
                                disabled={disabled || busy}
                                asChild
                            >
                                <label
                                    htmlFor={cameraId}
                                    className="cursor-pointer"
                                >
                                    <RefreshCw />
                                    Foto ulang
                                </label>
                            </Button>
                            <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-10"
                                disabled={disabled || busy}
                                onClick={() => onChange(null)}
                            >
                                <Trash2 />
                                Hapus
                            </Button>
                        </div>
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-[1fr_auto] gap-2">
                    <Button
                        type="button"
                        variant="outline"
                        className="h-14 justify-start gap-3 border-dashed text-[15px]"
                        disabled={disabled || busy}
                        asChild
                    >
                        <label htmlFor={cameraId} className="cursor-pointer">
                            <Camera className="size-5" />
                            {busy ? 'Memproses foto…' : 'Foto nota'}
                        </label>
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        className="h-14"
                        disabled={disabled || busy}
                        aria-label="Pilih nota dari galeri"
                        asChild
                    >
                        <label htmlFor={galleryId} className="cursor-pointer">
                            <Images className="size-5" />
                        </label>
                    </Button>
                </div>
            )}
            {error && (
                <p role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            )}
            {input(cameraId, true)}
            {input(galleryId, false)}
        </div>
    );
}
