import { FileSpreadsheet, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Field } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, ApiError, xsrf } from '@/lib/api';
import { cn } from '@/lib/utils';

type Info = {
    title: string;
    notes: string[];
    extra: { key: string; label: string; type: string; default?: string }[];
};
type Row = {
    line: number;
    status: 'ok' | 'new' | 'update' | 'unchanged' | 'error';
    message: string | null;
    cells: Record<string, string | null>;
};
type Preview = {
    summary: {
        total: number;
        ok: number;
        new: number;
        update: number;
        unchanged: number;
        error: number;
    };
    columns: { key: string; label: string }[];
    rows: Row[];
    payload: { line: number; cells: Record<string, string | null> }[];
};

const PREVIEW_LIMIT = 150;

const BADGE: Record<string, { label: string; cls: string }> = {
    ok: { label: 'Siap', cls: 'bg-success-soft text-success' },
    new: { label: 'Baru', cls: 'bg-info-soft text-info' },
    update: { label: 'Diperbarui', cls: 'bg-warning-soft text-warning' },
    unchanged: {
        label: 'Tidak berubah',
        cls: 'bg-muted text-muted-foreground',
    },
    error: { label: 'Salah', cls: 'bg-danger-soft text-danger' },
};

const STEPS = ['Unduh template', 'Unggah file', 'Pratinjau'];

/**
 * Import from Excel: download the filled template, upload, check the preview, then confirm.
 */
export function ImportDialog({
    type,
    onClose,
    onDone,
}: {
    type: string;
    onClose: () => void;
    onDone: () => void;
}) {
    const fileRef = useRef<HTMLInputElement>(null);
    const photoRef = useRef<HTMLInputElement>(null);
    const [excel, setExcel] = useState<File | null>(null);
    const [photos, setPhotos] = useState<File | null>(null);
    const [info, setInfo] = useState<Info | null>(null);
    const [infoBusy, setInfoBusy] = useState(true);
    const [extra, setExtra] = useState<Record<string, string>>({});
    const [preview, setPreview] = useState<Preview | null>(null);
    const [fileName, setFileName] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [showNotes, setShowNotes] = useState(true);

    useEffect(() => {
        setInfoBusy(true);
        api<Info>('GET', `/import/${type}`)
            .then((i) => {
                setInfo(i);
                setExtra(
                    Object.fromEntries(
                        i.extra.map((f) => [f.key, f.default ?? '']),
                    ),
                );
            })
            .catch((e) =>
                setError(e instanceof ApiError ? e.message : 'Gagal memuat.'),
            )
            .finally(() => setInfoBusy(false));
    }, [type]);

    const upload = async (
        file: File,
        photoZip: File | null = photos,
        keepOnFail = false,
    ) => {
        setBusy(true);
        setError('');
        setPreview(null);
        setFileName(file.name);
        setExcel(file);

        try {
            const body = new FormData();
            body.append('file', file);
            if (type === 'products' && photoZip) {
                body.append('photos', photoZip);
            }
            const res = await fetch(`/import/${type}/preview`, {
                method: 'POST',
                body,
                credentials: 'same-origin',
                headers: {
                    Accept: 'application/json',
                    'X-Requested-With': 'XMLHttpRequest',
                    'X-XSRF-TOKEN': xsrf(),
                },
            });
            const data = await res.json().catch(() => ({}));

            if (!res.ok) {
                throw new Error(
                    data.message ??
                        Object.values(data.errors ?? {}).flat()[0] ??
                        'File tidak bisa dibaca.',
                );
            }

            setPreview(data as Preview);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Gagal membaca file.');
            if (!keepOnFail) {
                setFileName('');
                if (fileRef.current) {
                    fileRef.current.value = '';
                }
            }
        } finally {
            setBusy(false);
        }
    };

    const apply = async () => {
        if (!preview) {
            return;
        }

        setBusy(true);

        try {
            let res: { message: string };

            if (type === 'products' && photos) {
                const body = new FormData();
                body.append('rows', JSON.stringify(preview.payload));
                body.append('extra', JSON.stringify(extra));
                body.append('photos', photos);
                const raw = await fetch(`/import/${type}/apply`, {
                    method: 'POST',
                    body,
                    credentials: 'same-origin',
                    headers: {
                        Accept: 'application/json',
                        'X-Requested-With': 'XMLHttpRequest',
                        'X-XSRF-TOKEN': xsrf(),
                    },
                });
                const data = await raw.json().catch(() => ({}));

                if (!raw.ok) {
                    throw new Error(
                        data.message ??
                            Object.values(data.errors ?? {}).flat()[0] ??
                            'Gagal mengimpor.',
                    );
                }

                res = data as { message: string };
            } else {
                res = await api<{ message: string }>(
                    'POST',
                    `/import/${type}/apply`,
                    { rows: preview.payload, extra },
                );
            }
            toast.success(res.message);
            onDone();
            onClose();
        } catch (e) {
            setError(
                e instanceof ApiError || e instanceof Error
                    ? e.message
                    : 'Gagal mengimpor.',
            );
        } finally {
            setBusy(false);
        }
    };

    const good = preview ? preview.summary.total - preview.summary.error : 0;
    const ordered = preview
        ? [
              ...preview.rows.filter((r) => r.status === 'error'),
              ...preview.rows.filter((r) => r.status !== 'error'),
          ]
        : [];
    const shown = ordered.slice(0, PREVIEW_LIMIT);
    const truncated = ordered.length > PREVIEW_LIMIT;
    const cols = preview?.columns ?? [];
    const step = preview ? 3 : fileName || busy ? 2 : 1;

    return (
        <Modal
            open
            onClose={onClose}
            title={info?.title ? `Impor ${info.title}` : 'Impor Excel'}
            description={
                type === 'products'
                    ? 'Unduh template, isi di Excel, unggah foto dalam ZIP bila perlu, lalu periksa pratinjau sebelum disimpan.'
                    : 'Unduh template, isi di Excel, unggah, lalu periksa pratinjau sebelum disimpan.'
            }
            className="sm:max-w-4xl"
        >
            <ol className="grid grid-cols-3 gap-2">
                {STEPS.map((label, i) => {
                    const n = i + 1;
                    const on = n === step;
                    const done = n < step;

                    return (
                        <li
                            key={label}
                            className={cn(
                                'min-w-0 rounded-lg border px-2 py-2 text-center text-xs font-semibold break-words',
                                on &&
                                    'border-primary bg-primary/5 text-foreground',
                                done &&
                                    'border-success/40 bg-success-soft text-success',
                                !on &&
                                    !done &&
                                    'border-border text-muted-foreground',
                            )}
                        >
                            {n}. {label}
                        </li>
                    );
                })}
            </ol>

            <div className="grid gap-3 rounded-xl border bg-muted/30 p-3">
                <p className="text-sm font-medium">1. Unduh template</p>
                <div className="flex flex-wrap items-center gap-2">
                    <Button asChild variant="outline" className="h-11">
                        <a href={`/import/${type}/template`}>
                            <FileSpreadsheet /> Unduh template
                        </a>
                    </Button>
                    {info && info.notes.length > 0 && (
                        <button
                            type="button"
                            className="text-sm text-muted-foreground underline"
                            onClick={() => setShowNotes((v) => !v)}
                        >
                            {showNotes ? 'Tutup petunjuk' : 'Lihat petunjuk'}
                        </button>
                    )}
                </div>
                {infoBusy && (
                    <p className="text-sm text-muted-foreground">
                        Memuat petunjuk…
                    </p>
                )}
                {showNotes && info && (
                    <ul className="grid gap-1 rounded-lg bg-muted p-3 text-sm">
                        {info.notes.map((n) => (
                            <li key={n}>{n}</li>
                        ))}
                    </ul>
                )}
            </div>

            {info?.extra.map((f) => (
                <Field key={f.key} label={f.label}>
                    <Input
                        className="h-11"
                        type={f.type}
                        value={extra[f.key] ?? ''}
                        onChange={(e) =>
                            setExtra({ ...extra, [f.key]: e.target.value })
                        }
                    />
                </Field>
            ))}

            <div className="grid gap-2 rounded-xl border p-3">
                <Field label="2. File Excel yang sudah diisi">
                    <input
                        ref={fileRef}
                        type="file"
                        accept=".xlsx,.xls,.csv"
                        disabled={busy || infoBusy}
                        onChange={(e) => {
                            const f = e.target.files?.[0];

                            if (f) {
                                void upload(f);
                            }
                        }}
                    />
                </Field>
                {fileName && (
                    <p className="text-xs text-muted-foreground">{fileName}</p>
                )}
                {type === 'products' && (
                    <Field label="ZIP foto (opsional)">
                        <input
                            ref={photoRef}
                            type="file"
                            accept=".zip,application/zip"
                            disabled={busy || infoBusy}
                            onChange={(e) => {
                                const zip = e.target.files?.[0] ?? null;
                                setPhotos(zip);

                                if (excel) {
                                    void upload(excel, zip, true);
                                }
                            }}
                        />
                        <p className="text-xs text-muted-foreground">
                            Isi nama file di kolom Foto, atau beri nama file
                            sama dengan SKU atau nama menu. JPG, PNG, atau WEBP.
                        </p>
                        {photos && (
                            <p className="text-xs text-muted-foreground">
                                {photos.name}
                            </p>
                        )}
                    </Field>
                )}
            </div>

            {error && (
                <p
                    role="alert"
                    className="rounded-lg bg-danger-soft p-3 text-sm text-danger"
                >
                    {error}
                </p>
            )}
            {busy && !preview && (
                <p className="text-sm text-muted-foreground">Membaca file…</p>
            )}

            {preview && (
                <div className="grid gap-3">
                    <p className="text-sm font-medium">3. Pratinjau</p>
                    <div
                        className="flex flex-wrap gap-2 text-sm"
                        aria-live="polite"
                    >
                        <span className="rounded bg-muted px-2 py-1">
                            {preview.summary.total} baris
                        </span>
                        {(
                            [
                                'new',
                                'update',
                                'unchanged',
                                'ok',
                                'error',
                            ] as const
                        ).map(
                            (s) =>
                                preview.summary[s] > 0 && (
                                    <span
                                        key={s}
                                        className={cn(
                                            'rounded px-2 py-1',
                                            BADGE[s].cls,
                                        )}
                                    >
                                        {preview.summary[s]}{' '}
                                        {BADGE[s].label.toLowerCase()}
                                    </span>
                                ),
                        )}
                    </div>
                    <div className="max-h-72 overflow-auto rounded-lg border">
                        <table className="w-max min-w-full text-sm">
                            <thead className="sticky top-0 bg-muted text-left">
                                <tr>
                                    <th className="px-2 py-1.5 whitespace-nowrap">
                                        Baris
                                    </th>
                                    <th className="px-2 py-1.5 whitespace-nowrap">
                                        Status
                                    </th>
                                    {cols.map((c) => (
                                        <th
                                            key={c.key}
                                            className="px-2 py-1.5 whitespace-nowrap"
                                        >
                                            {c.label}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {shown.map((r) => (
                                    <tr
                                        key={r.line}
                                        className="border-t align-top"
                                    >
                                        <td className="px-2 py-1.5 tabular-nums">
                                            {r.line}
                                        </td>
                                        <td className="px-2 py-1.5">
                                            <span
                                                className={cn(
                                                    'rounded px-1.5 py-0.5 text-xs font-medium',
                                                    BADGE[r.status].cls,
                                                )}
                                            >
                                                {BADGE[r.status].label}
                                            </span>
                                            {r.message && (
                                                <span className="mt-1 block text-xs text-muted-foreground">
                                                    {r.message}
                                                </span>
                                            )}
                                        </td>
                                        {cols.map((c) => (
                                            <td
                                                key={c.key}
                                                className="max-w-48 truncate px-2 py-1.5"
                                                title={r.cells[c.key] ?? ''}
                                            >
                                                {r.cells[c.key] ?? ''}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {truncated && (
                        <p className="text-sm text-muted-foreground">
                            Ditampilkan {PREVIEW_LIMIT} dari {ordered.length}{' '}
                            baris (yang salah di atas). Semua baris yang benar
                            tetap diimpor.
                        </p>
                    )}
                    {preview.summary.error > 0 && good > 0 && (
                        <p className="text-sm text-warning">
                            Baris yang salah dilewati. Perbaiki di Excel lalu
                            unggah lagi, atau lanjutkan dengan baris yang benar.
                        </p>
                    )}
                    {good === 0 && (
                        <p className="text-sm text-danger">
                            Tidak ada baris yang bisa diimpor. Perbaiki file
                            lalu unggah lagi.
                        </p>
                    )}
                    <Button
                        className="h-12"
                        disabled={busy || good === 0}
                        onClick={() => void apply()}
                    >
                        <Upload /> Impor {good} baris
                    </Button>
                </div>
            )}
        </Modal>
    );
}
