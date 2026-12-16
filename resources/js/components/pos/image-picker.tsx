import { ImagePlus, TriangleAlert } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
    IMAGE_SPECS,
    type ImageSpecKey,
} from '@/lib/image-specs';
import { cn } from '@/lib/utils';

type Size = { w: number; h: number };

const kb = (bytes: number) =>
    bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
        : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * A photo field that shows what will be used and how big it is: the current image or the one just picked,
 * its pixel size and file size, the size we recommend, and a warning when the picked photo is too small or too heavy.
 *
 * Pass `spec` (product | logo | banner | receipt) to fill recommend / maxMb / aspect / note from IMAGE_SPECS.
 */
export function ImagePicker({
    file,
    onChange,
    current,
    spec,
    recommend: recommendProp,
    maxMb: maxMbProp,
    aspect: aspectProp,
    previewClass = 'max-w-sm',
    note: noteProp,
    disabled,
}: {
    file: File | null;
    onChange: (file: File | null) => void;
    /** URL of the image that is saved now. */
    current?: string | null;
    /** Preset: product | logo | banner | receipt — fills size guide + max MB. */
    spec?: ImageSpecKey;
    /** Recommended pixel size; a picked photo smaller than this is flagged. */
    recommend?: Size;
    maxMb?: number;
    /** Tailwind aspect class of the preview box. */
    aspect?: string;
    /** Width limit of the preview box. */
    previewClass?: string;
    /** What the server does with it, e.g. "Otomatis jadi WebP, maks 800 px". */
    note?: string;
    disabled?: boolean;
}) {
    const preset = spec ? IMAGE_SPECS[spec] : null;
    const recommend = recommendProp ?? preset?.recommend;
    const maxMb = maxMbProp ?? preset?.maxMb ?? IMAGE_SPECS.product.maxMb;
    const aspect = aspectProp ?? preset?.aspect ?? 'aspect-square';
    const note = noteProp ?? preset?.note;

    const id = useId();
    const [url, setUrl] = useState<string | null>(null);
    const [size, setSize] = useState<Size | null>(null);
    const [savedSize, setSavedSize] = useState<Size | null>(null);
    const [rejectMsg, setRejectMsg] = useState<string | null>(null);

    useEffect(() => {
        if (!file) {
            setUrl(null);
            setSize(null);

            return;
        }

        const u = URL.createObjectURL(file);
        setUrl(u);
        const img = new Image();
        img.onload = () =>
            setSize({ w: img.naturalWidth, h: img.naturalHeight });
        img.src = u;

        return () => URL.revokeObjectURL(u);
    }, [file]);

    const shown = url ?? current ?? null;
    const small =
        !!size && !!recommend && (size.w < recommend.w || size.h < recommend.h);
    const heavy = !!file && file.size > maxMb * 1024 * 1024;

    const pick = (next: File | null) => {
        setRejectMsg(null);
        if (next && next.size > maxMb * 1024 * 1024) {
            setRejectMsg(
                `File ${kb(next.size)} melebihi batas ${maxMb} MB. Pilih gambar yang lebih kecil.`,
            );
            onChange(null);

            return;
        }
        onChange(next);
    };

    return (
        <div className="grid gap-2">
            <div
                className={cn(
                    'relative w-full overflow-hidden rounded-xl border bg-muted',
                    previewClass,
                    aspect,
                )}
            >
                {shown ? (
                    <img
                        src={shown}
                        alt="Pratinjau foto"
                        className="size-full object-cover"
                        onLoad={(e) => {
                            if (!url) {
                                setSavedSize({
                                    w: e.currentTarget.naturalWidth,
                                    h: e.currentTarget.naturalHeight,
                                });
                            }
                        }}
                    />
                ) : (
                    <div className="flex size-full flex-col items-center justify-center gap-1 px-3 text-center text-sm text-muted-foreground">
                        <ImagePlus className="size-6" />
                        {recommend ? (
                            <>
                                <span className="font-medium text-foreground">
                                    {recommend.w} × {recommend.h} px
                                </span>
                                <span>maks {maxMb} MB</span>
                            </>
                        ) : (
                            <>Belum ada foto · maks {maxMb} MB</>
                        )}
                    </div>
                )}
            </div>

            <p className="text-sm tabular-nums">
                {file && size ? (
                    <>
                        <span className="font-medium">
                            {size.w} × {size.h} px
                        </span>{' '}
                        · {kb(file.size)}
                    </>
                ) : !file && current && savedSize ? (
                    <>
                        Tersimpan:{' '}
                        <span className="font-medium">
                            {savedSize.w} × {savedSize.h} px
                        </span>
                    </>
                ) : (
                    <span className="text-muted-foreground">
                        {recommend
                            ? `Disarankan ${recommend.w} × ${recommend.h} px`
                            : 'Pilih foto'}
                    </span>
                )}
                <span className="text-muted-foreground">
                    {' '}
                    · maks {maxMb} MB
                    {recommend && (file || current)
                        ? ` · disarankan ${recommend.w} × ${recommend.h} px`
                        : ''}
                </span>
            </p>
            {note && <p className="text-xs text-muted-foreground">{note}</p>}

            {(rejectMsg || small || heavy) && (
                <p
                    role="alert"
                    className="flex items-start gap-1.5 text-sm text-warning"
                >
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                    {rejectMsg
                        ? rejectMsg
                        : heavy
                          ? `Ukuran file lebih dari ${maxMb} MB, akan ditolak.`
                          : `Lebih kecil dari ukuran disarankan (${recommend?.w} × ${recommend?.h} px), bisa tampak buram.`}
                </p>
            )}

            <div className="flex flex-wrap gap-2">
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    disabled={disabled}
                    asChild
                >
                    <label htmlFor={id} className="cursor-pointer">
                        <ImagePlus />
                        {shown ? 'Ganti foto' : 'Pilih foto'}
                    </label>
                </Button>
                {file && (
                    <Button
                        type="button"
                        variant="ghost"
                        className="h-11"
                        onClick={() => pick(null)}
                    >
                        Batal pilih
                    </Button>
                )}
            </div>
            <input
                id={id}
                type="file"
                accept="image/*"
                className="sr-only"
                disabled={disabled}
                onChange={(e) => {
                    pick(e.target.files?.[0] ?? null);
                    e.target.value = '';
                }}
            />
        </div>
    );
}
