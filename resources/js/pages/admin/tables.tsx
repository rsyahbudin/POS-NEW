import { copyText } from '@/lib/copy';
import { Head, router, usePage } from '@inertiajs/react';
import {
    Copy,
    ExternalLink,
    FileSpreadsheet,
    MoreVertical,
    Plus,
    Printer,
    RefreshCw,
} from 'lucide-react';
import { useState } from 'react';
import { ImportDialog } from '@/components/pos/import-dialog';
import { FormFooter } from '@/components/pos/form-layout';
import { Modal } from '@/components/pos/modal';
import { Field, PageHeader, Select, Tabs } from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { canImport, importPermissions } from '@/lib/can-import';
import { toast } from 'sonner';

type Table = {
    id: number;
    name: string;
    capacity: number;
    qr_enabled: boolean;
    status: string;
    qr_url: string;
};
type Area = {
    id: number;
    name: string;
    note: string | null;
    photo: string | null;
    tables: Table[];
};

export default function TablesPage({ areas }: { areas: Area[] }) {
    const [area, setArea] = useState('');
    const perms = importPermissions(
        usePage().props.auth.user as { permissions?: string[] } | null,
    );
    const [importing, setImporting] = useState(false);
    const [newArea, setNewArea] = useState(false);
    const [picked, setPicked] = useState('');
    const cur = areas.some((a) => String(a.id) === picked)
        ? picked
        : String(areas[0]?.id ?? '');
    const tableCount = areas.reduce((n, a) => n + a.tables.length, 0);
    const qrCount = areas.reduce(
        (n, a) => n + a.tables.filter((t) => t.qr_enabled).length,
        0,
    );
    const [areaForm, setAreaForm] = useState<{
        id: number;
        name: string;
        note: string;
        photo: string | null;
        file: File | null;
        remove: boolean;
    } | null>(null);
    const { errors } = usePage().props as unknown as {
        errors: Record<string, string>;
    };
    const [form, setForm] = useState<{
        id?: number;
        name: string;
        capacity: number;
        area_id: number;
    } | null>(null);

    return (
        <>
            <Head title="Meja & QR" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Meja & QR"
                    subtitle={`${tableCount} meja · ${areas.length} area · ${qrCount} QR aktif`}
                    actions={
                        <>
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() => setNewArea(true)}
                            >
                                <Plus /> Area
                            </Button>
                            {canImport('tables', perms) && (
                                <Button
                                    variant="outline"
                                    className="h-11"
                                    onClick={() => setImporting(true)}
                                >
                                    <FileSpreadsheet /> Impor Excel
                                </Button>
                            )}
                            <Button asChild variant="outline" className="h-11">
                                <a
                                    href="/admin/tables-qr.pdf"
                                    target="_blank"
                                    rel="noreferrer"
                                >
                                    <Printer /> Cetak semua QR (PDF)
                                </a>
                            </Button>
                            <Button
                                className="h-11"
                                disabled={!areas.length}
                                onClick={() =>
                                    setForm({
                                        name: '',
                                        capacity: 4,
                                        area_id: areas[0]?.id ?? 0,
                                    })
                                }
                            >
                                <Plus /> Meja
                            </Button>
                        </>
                    }
                />

                {areas.length === 0 && (
                    <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
                        Belum ada area. Klik + Area (mis. Indoor), lalu tambah
                        meja.
                    </p>
                )}

                {areas.length > 0 && (
                    <Tabs
                        value={cur}
                        onChange={setPicked}
                        tabs={areas.map((a) => ({
                            id: String(a.id),
                            label: `${a.name} · ${a.tables.length}`,
                        }))}
                    />
                )}

                {areas
                    .filter((a) => String(a.id) === cur)
                    .map((a) => (
                        <section key={a.id} aria-label={a.name}>
                            <div className="mb-2 flex items-center justify-end gap-2">
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button
                                            variant="ghost"
                                            size="icon"
                                            className="size-10 shrink-0"
                                            aria-label={`Aksi area ${a.name}`}
                                        >
                                            <MoreVertical />
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                        align="end"
                                        className="min-w-44"
                                    >
                                        <DropdownMenuItem
                                            className="h-11"
                                            onSelect={() =>
                                                setAreaForm({
                                                    id: a.id,
                                                    name: a.name,
                                                    note: a.note ?? '',
                                                    photo: a.photo,
                                                    file: null,
                                                    remove: false,
                                                })
                                            }
                                        >
                                            Ubah nama dan foto
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            asChild
                                            className="h-11"
                                        >
                                            <a
                                                href={`/admin/tables-qr.pdf?area_id=${a.id}`}
                                                target="_blank"
                                                rel="noreferrer"
                                            >
                                                <Printer /> QR area (PDF)
                                            </a>
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            className="h-11 text-destructive focus:text-destructive"
                                            onSelect={() =>
                                                confirm(
                                                    `Hapus area ${a.name}?`,
                                                ) &&
                                                router.delete(
                                                    `/admin/areas/${a.id}`,
                                                    { preserveScroll: true },
                                                )
                                            }
                                        >
                                            Hapus area
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,14.5rem),1fr))] gap-3">
                                {a.tables.map((t) => (
                                    <div
                                        key={t.id}
                                        className={`grid min-w-0 gap-2 rounded-[14px] border p-4 ${t.qr_enabled ? 'bg-card' : 'bg-muted/50'}`}
                                    >
                                        <div className="flex flex-wrap items-start justify-between gap-2">
                                            <span
                                                className={`min-w-0 font-display text-2xl font-semibold break-words tabular-nums ${t.qr_enabled ? '' : 'text-muted-foreground'}`}
                                            >
                                                {t.name}
                                            </span>
                                            <Badge
                                                variant={
                                                    t.qr_enabled
                                                        ? 'success'
                                                        : 'neutral'
                                                }
                                            >
                                                {t.qr_enabled
                                                    ? 'QR aktif'
                                                    : 'Nonaktif'}
                                            </Badge>
                                        </div>
                                        <p className="text-[13px] text-muted-foreground">
                                            Kapasitas {t.capacity} · token …
                                            {t.qr_url.slice(-4)}
                                        </p>
                                        <div className="mt-2 flex flex-wrap items-center gap-2">
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                className="h-10"
                                                onClick={() =>
                                                    setForm({
                                                        id: t.id,
                                                        name: t.name,
                                                        capacity: t.capacity,
                                                        area_id: a.id,
                                                    })
                                                }
                                            >
                                                Ubah
                                            </Button>
                                            <Button
                                                size="sm"
                                                variant={
                                                    t.qr_enabled
                                                        ? 'outline'
                                                        : 'destructive'
                                                }
                                                className="h-10"
                                                aria-pressed={!t.qr_enabled}
                                                onClick={() =>
                                                    fetch(
                                                        `/pos/tables/${t.id}/qr`,
                                                        {
                                                            method: 'POST',
                                                            headers: {
                                                                'Content-Type':
                                                                    'application/json',
                                                                Accept: 'application/json',
                                                                'X-XSRF-TOKEN':
                                                                    decodeURIComponent(
                                                                        document.cookie.match(
                                                                            /XSRF-TOKEN=([^;]+)/,
                                                                        )?.[1] ??
                                                                            '',
                                                                    ),
                                                            },
                                                            body: JSON.stringify(
                                                                {
                                                                    qr_enabled:
                                                                        !t.qr_enabled,
                                                                },
                                                            ),
                                                        },
                                                    ).then(() =>
                                                        router.reload(),
                                                    )
                                                }
                                            >
                                                {t.qr_enabled
                                                    ? 'QR aktif'
                                                    : 'QR nonaktif'}
                                            </Button>
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="ml-auto size-10"
                                                        aria-label={`Aksi ${t.name}`}
                                                    >
                                                        <MoreVertical />
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent
                                                    align="end"
                                                    className="min-w-48"
                                                >
                                                    <DropdownMenuItem
                                                        asChild
                                                        className="h-11"
                                                    >
                                                        <a
                                                            href={`/admin/tables-qr.pdf?table_id=${t.id}`}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                        >
                                                            <Printer /> Cetak QR
                                                            (PDF)
                                                        </a>
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        asChild
                                                        className="h-11"
                                                    >
                                                        <a
                                                            href={t.qr_url}
                                                            target="_blank"
                                                            rel="noreferrer"
                                                        >
                                                            <ExternalLink />{' '}
                                                            Buka menu QR (tes)
                                                        </a>
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        className="h-11"
                                                        onSelect={() =>
                                                            void copyText(
                                                                t.qr_url,
                                                            ).then((done) => {
                                                                if (done) {
                                                                    toast.success(
                                                                        `Link ${t.name} disalin.`,
                                                                    );
                                                                }
                                                            })
                                                        }
                                                    >
                                                        <Copy /> Salin link QR
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        className="h-11"
                                                        onSelect={() =>
                                                            confirm(
                                                                `Buat ulang QR ${t.name}? QR lama langsung tidak berlaku.`,
                                                            ) &&
                                                            router.post(
                                                                `/admin/tables/${t.id}/regenerate-token`,
                                                                {},
                                                                {
                                                                    preserveScroll: true,
                                                                },
                                                            )
                                                        }
                                                    >
                                                        <RefreshCw /> Token QR
                                                        baru
                                                    </DropdownMenuItem>
                                                    <DropdownMenuItem
                                                        className="h-11 text-destructive focus:text-destructive"
                                                        onSelect={() =>
                                                            confirm(
                                                                `Hapus ${t.name}?`,
                                                            ) &&
                                                            router.delete(
                                                                `/admin/tables/${t.id}`,
                                                                {
                                                                    preserveScroll: true,
                                                                },
                                                            )
                                                        }
                                                    >
                                                        Hapus meja
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </section>
                    ))}
            </div>

            {importing && (
                <ImportDialog
                    type="tables"
                    onClose={() => setImporting(false)}
                    onDone={() => router.reload()}
                />
            )}

            {newArea && (
                <Modal open onClose={() => setNewArea(false)} title="Area baru">
                    <Field label="Nama area">
                        <Input
                            className="h-11"
                            placeholder="mis. Lantai 2"
                            value={area}
                            onChange={(e) => setArea(e.target.value)}
                        />
                    </Field>
                    <Button
                        size="lg"
                        disabled={!area.trim()}
                        onClick={() =>
                            router.post(
                                '/admin/areas',
                                { name: area },
                                {
                                    preserveScroll: true,
                                    onSuccess: () => {
                                        setArea('');
                                        setNewArea(false);
                                    },
                                },
                            )
                        }
                    >
                        Tambah area
                    </Button>
                </Modal>
            )}

            {areaForm && (
                <Modal open onClose={() => setAreaForm(null)} title="Ubah area">
                    <Field label="Nama area">
                        <Input
                            className="h-11"
                            value={areaForm.name}
                            onChange={(e) =>
                                setAreaForm({
                                    ...areaForm,
                                    name: e.target.value,
                                })
                            }
                        />
                    </Field>
                    <Field label="Keterangan untuk tamu (opsional)">
                        <Input
                            className="h-11"
                            maxLength={120}
                            placeholder="Mis. outdoor, boleh merokok"
                            value={areaForm.note}
                            onChange={(e) =>
                                setAreaForm({
                                    ...areaForm,
                                    note: e.target.value,
                                })
                            }
                        />
                    </Field>
                    <Field
                        label="Foto area"
                        hint="Tampil di halaman booking. Foto landscape paling bagus."
                        error={errors.photo}
                    >
                        <Input
                            type="file"
                            accept="image/*"
                            className="h-11"
                            onChange={(e) =>
                                setAreaForm({
                                    ...areaForm,
                                    file: e.target.files?.[0] ?? null,
                                    remove: false,
                                })
                            }
                        />
                    </Field>
                    {areaForm.photo && !areaForm.file && !areaForm.remove && (
                        <div className="grid gap-2">
                            <img
                                src={areaForm.photo}
                                alt={`Foto area ${areaForm.name}`}
                                className="aspect-video w-full rounded-xl object-cover"
                            />
                            <Button
                                variant="outline"
                                className="h-11"
                                onClick={() =>
                                    setAreaForm({ ...areaForm, remove: true })
                                }
                            >
                                Hapus foto
                            </Button>
                        </div>
                    )}
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={!areaForm.name.trim()}
                            onClick={() =>
                                // files only travel in a multipart POST
                                router.post(
                                    `/admin/areas/${areaForm.id}`,
                                    {
                                        _method: 'put',
                                        name: areaForm.name,
                                        note: areaForm.note,
                                        photo: areaForm.file,
                                        remove_photo: areaForm.remove ? 1 : 0,
                                    },
                                    {
                                        preserveScroll: true,
                                        forceFormData: true,
                                        onSuccess: () => setAreaForm(null),
                                    },
                                )
                            }
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}

            {form && (
                <Modal
                    open
                    onClose={() => setForm(null)}
                    title={form.id ? 'Ubah meja' : 'Meja baru'}
                >
                    <Field label="Nama meja">
                        <Input
                            className="h-11"
                            value={form.name}
                            onChange={(e) =>
                                setForm({ ...form, name: e.target.value })
                            }
                        />
                    </Field>
                    <Field label="Kapasitas kursi">
                        <Input
                            className="h-11"
                            type="number"
                            min={1}
                            value={form.capacity}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    capacity: Number(e.target.value),
                                })
                            }
                        />
                    </Field>
                    <Field label="Area">
                        <Select
                            value={form.area_id}
                            onChange={(e) =>
                                setForm({
                                    ...form,
                                    area_id: Number(e.target.value),
                                })
                            }
                        >
                            {areas.map((a) => (
                                <option key={a.id} value={a.id}>
                                    {a.name}
                                </option>
                            ))}
                        </Select>
                    </Field>
                    <FormFooter>
                        <Button
                            className="h-12"
                            disabled={!form.name.trim()}
                            onClick={() => {
                                const o = {
                                    preserveScroll: true,
                                    onSuccess: () => setForm(null),
                                };
                                if (form.id) {
                                    router.put(
                                        `/admin/tables/${form.id}`,
                                        form,
                                        o,
                                    );
                                } else {
                                    router.post('/admin/tables', form, o);
                                }
                            }}
                        >
                            Simpan
                        </Button>
                    </FormFooter>
                </Modal>
            )}
        </>
    );
}
