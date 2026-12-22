import { Head, router, usePage } from '@inertiajs/react';
import { Lock, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import { Field, PageHeader } from '@/components/pos/ui';
import { SubNav, accessTabs } from '@/components/pos/sub-nav';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Item = { name: string; label: string; hint: string };
type Group = { key: string; label: string; items: Item[] };
type Role = {
    id: number;
    name: string;
    label: string;
    built_in: boolean;
    locked: boolean;
    pin_login: boolean;
    shell: 'floor' | 'office' | null;
    users_count: number;
    permissions: string[];
};

export default function RolesPage({
    groups,
    roles,
}: {
    groups: Group[];
    roles: Role[];
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [newOpen, setNewOpen] = useState(false);
    const [activeId, setActiveId] = useState(
        roles.find((r) => !r.locked)?.id ?? roles[0]?.id,
    );
    const active = roles.find((r) => r.id === activeId) ?? roles[0];
    const [drafts, setDrafts] = useState<Record<number, string[]>>({});
    const [pinDrafts, setPinDrafts] = useState<Record<number, boolean>>({});
    const [shellDrafts, setShellDrafts] = useState<
        Record<number, 'floor' | 'office' | ''>
    >({});
    const [labelDrafts, setLabelDrafts] = useState<Record<number, string>>({});
    const [newName, setNewName] = useState('');

    if (!active) {
        return null;
    }

    const current = active.locked
        ? groups.flatMap((g) => g.items.map((i) => i.name))
        : (drafts[active.id] ?? active.permissions);
    const pinLogin = pinDrafts[active.id] ?? active.pin_login;
    const shell = shellDrafts[active.id] ?? active.shell ?? '';
    const label = labelDrafts[active.id] ?? active.label;
    const dirty =
        !active.locked &&
        ((drafts[active.id] !== undefined &&
            [...drafts[active.id]].sort().join() !==
                [...active.permissions].sort().join()) ||
            pinLogin !== active.pin_login ||
            label.trim() !== active.label ||
            shell !== (active.shell ?? ''));

    const toggle = (name: string) => {
        if (active.locked) {
            return;
        }

        setDrafts((d) => {
            const base = d[active.id] ?? active.permissions;

            return {
                ...d,
                [active.id]: base.includes(name)
                    ? base.filter((x) => x !== name)
                    : [...base, name],
            };
        });
    };

    const setGroup = (g: Group, on: boolean) => {
        if (active.locked) {
            return;
        }

        setDrafts((d) => {
            const base = d[active.id] ?? active.permissions;
            const names = g.items.map((i) => i.name);

            return {
                ...d,
                [active.id]: on
                    ? [...new Set([...base, ...names])]
                    : base.filter((x) => !names.includes(x)),
            };
        });
    };

    return (
        <>
            <Head title="Peran & Akses" />
            <div className="mx-auto grid w-full max-w-[1400px] gap-5 p-4 md:p-6">
                <PageHeader
                    title="Peran & hak akses"
                    subtitle="Atur fitur apa saja yang boleh diakses tiap peran. Perubahan langsung berlaku di login berikutnya dan tercatat di audit log."
                    actions={
                        <Button
                            className="h-11"
                            onClick={() => setNewOpen(true)}
                        >
                            <Plus />
                            Peran
                        </Button>
                    }
                />
                <SubNav tabs={accessTabs} />
                {Object.values(errors ?? {})[0] && (
                    <p role="alert" className="text-sm text-destructive">
                        {Object.values(errors)[0]}
                    </p>
                )}

                <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
                    <aside
                        className="grid content-start gap-0.5 rounded-[14px] border bg-card p-2"
                        aria-label="Daftar peran"
                    >
                        {roles.map((r) => (
                            <button
                                key={r.id}
                                onClick={() => setActiveId(r.id)}
                                aria-pressed={r.id === active.id}
                                className={cn(
                                    'flex min-h-12 items-center justify-between rounded-lg px-3 py-2 text-left',
                                    r.id === active.id
                                        ? 'bg-accent text-accent-foreground'
                                        : 'hover:bg-muted',
                                )}
                            >
                                <span>
                                    <span className="block font-medium">
                                        {r.label}
                                    </span>
                                    <span className="text-xs text-muted-foreground">
                                        {r.users_count} user ·{' '}
                                        {r.locked
                                            ? 'semua izin'
                                            : `${r.permissions.length} izin`}
                                    </span>
                                </span>
                                {r.locked ? (
                                    <Lock
                                        className="size-4 text-muted-foreground"
                                        aria-label="Terkunci"
                                    />
                                ) : (
                                    <ShieldCheck className="size-4 text-muted-foreground" />
                                )}
                            </button>
                        ))}
                    </aside>
                    <Modal
                        open={newOpen}
                        onClose={() => setNewOpen(false)}
                        title="Peran baru"
                    >
                        <div className="grid gap-3">
                            <Field label="Nama peran">
                                <Input
                                    className="h-11"
                                    value={newName}
                                    onChange={(e) => setNewName(e.target.value)}
                                    placeholder="mis. Supervisor Bar"
                                />
                            </Field>
                            <Button
                                className="h-11"
                                disabled={!newName.trim()}
                                onClick={() =>
                                    router.post(
                                        '/admin/roles',
                                        { name: newName, permissions: [] },
                                        {
                                            preserveScroll: true,
                                            onSuccess: () => {
                                                setNewName('');
                                                setNewOpen(false);
                                            },
                                        },
                                    )
                                }
                            >
                                <Plus /> Buat peran
                            </Button>
                        </div>
                    </Modal>

                    <section
                        className="grid content-start gap-4"
                        aria-label={`Izin ${active.label}`}
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 className="text-lg font-semibold">
                                {active.label}
                            </h2>
                            <div className="flex flex-wrap gap-2">
                                {!active.built_in && (
                                    <Button
                                        variant="ghost"
                                        className="h-11"
                                        onClick={() =>
                                            confirm(
                                                `Hapus peran ${active.label}?`,
                                            ) &&
                                            router.delete(
                                                `/admin/roles/${active.id}`,
                                                { preserveScroll: true },
                                            )
                                        }
                                    >
                                        Hapus peran
                                    </Button>
                                )}
                                {!active.locked && (
                                    <Button
                                        className="h-11"
                                        disabled={!dirty}
                                        onClick={() =>
                                            router.put(
                                                `/admin/roles/${active.id}`,
                                                {
                                                    label: label.trim(),
                                                    permissions: current,
                                                    pin_login: pinLogin,
                                                    shell: shell || null,
                                                },
                                                {
                                                    preserveScroll: true,
                                                    onSuccess: () => {
                                                        setDrafts((d) => {
                                                            const n = { ...d };
                                                            delete n[active.id];
                                                            return n;
                                                        });
                                                        setPinDrafts((d) => {
                                                            const n = { ...d };
                                                            delete n[active.id];
                                                            return n;
                                                        });
                                                        setShellDrafts((d) => {
                                                            const n = { ...d };
                                                            delete n[active.id];
                                                            return n;
                                                        });
                                                        setLabelDrafts((d) => {
                                                            const n = { ...d };
                                                            delete n[active.id];
                                                            return n;
                                                        });
                                                    },
                                                },
                                            )
                                        }
                                    >
                                        Simpan perubahan
                                    </Button>
                                )}
                            </div>
                        </div>
                        {!active.locked && (
                            <Field
                                label="Nama tampilan"
                                hint="Nama yang tampil di daftar user dan laporan. Hak akses peran tidak berubah. Kosongkan untuk kembali ke nama awal."
                            >
                                <Input
                                    className="h-11"
                                    maxLength={60}
                                    value={label}
                                    onChange={(e) =>
                                        setLabelDrafts((d) => ({
                                            ...d,
                                            [active.id]: e.target.value,
                                        }))
                                    }
                                />
                            </Field>
                        )}
                        {active.locked && (
                            <p className="rounded-lg bg-muted p-3 text-sm">
                                Owner selalu punya semua izin dan tidak bisa
                                diubah.
                            </p>
                        )}

                        {!active.locked && (
                            <label className="grid gap-1.5 rounded-[14px] border bg-card p-3">
                                <span className="text-sm font-medium">
                                    Tampilan
                                </span>
                                <select
                                    className="h-11 rounded-lg border bg-background px-3 text-sm"
                                    value={shell}
                                    onChange={(e) =>
                                        setShellDrafts((d) => ({
                                            ...d,
                                            [active.id]: e.target.value as
                                                | 'floor'
                                                | 'office'
                                                | '',
                                        }))
                                    }
                                >
                                    <option value="">
                                        Otomatis (ikut izin yang dipegang)
                                    </option>
                                    <option value="floor">
                                        Staf: bilah atas, tanpa sidebar
                                    </option>
                                    <option value="office">
                                        Back office: dengan sidebar
                                    </option>
                                </select>
                                <span className="text-xs text-muted-foreground">
                                    Staf lapangan memakai tampilan ringkas dan
                                    membuka halaman lain lewat tombol Menu.
                                    Pilih Staf supaya peran ini tidak pernah
                                    mendapat sidebar, walau punya izin back
                                    office. Otomatis: sidebar muncul begitu satu
                                    izin back office dipegang.
                                </span>
                            </label>
                        )}

                        {!active.locked && (
                            <label className="flex cursor-pointer items-start gap-3 rounded-[14px] border bg-card p-3">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 size-5 shrink-0"
                                    checked={pinLogin}
                                    onChange={(e) =>
                                        setPinDrafts((d) => ({
                                            ...d,
                                            [active.id]: e.target.checked,
                                        }))
                                    }
                                />
                                <span>
                                    <span className="block text-sm font-medium">
                                        Login dengan PIN
                                    </span>
                                    <span className="block text-xs text-muted-foreground">
                                        Semua akun di peran ini masuk cukup
                                        dengan PIN 6 digit masing-masing (PIN
                                        tiap orang berbeda, diatur di menu
                                        User). Matikan untuk peran kantor yang
                                        memakai username + password.
                                    </span>
                                </span>
                            </label>
                        )}

                        {groups.map((g) => {
                            const allOn = g.items.every((i) =>
                                current.includes(i.name),
                            );

                            return (
                                <fieldset
                                    key={g.key}
                                    className="rounded-[14px] border bg-card p-3"
                                >
                                    <legend className="px-1 text-sm font-semibold">
                                        {g.label}
                                    </legend>
                                    {!active.locked && (
                                        <button
                                            type="button"
                                            className="mb-2 text-xs text-primary underline"
                                            onClick={() => setGroup(g, !allOn)}
                                        >
                                            {allOn
                                                ? 'Cabut semua'
                                                : 'Pilih semua'}
                                        </button>
                                    )}
                                    <ul className="grid gap-1">
                                        {g.items.map((i) => (
                                            <li key={i.name}>
                                                <label
                                                    className={cn(
                                                        'flex cursor-pointer items-start gap-3 rounded-lg p-2',
                                                        !active.locked &&
                                                            'hover:bg-muted/50',
                                                    )}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        className="mt-0.5 size-5 shrink-0"
                                                        checked={current.includes(
                                                            i.name,
                                                        )}
                                                        disabled={active.locked}
                                                        onChange={() =>
                                                            toggle(i.name)
                                                        }
                                                    />
                                                    <span>
                                                        <span className="block text-sm font-medium">
                                                            {i.label}
                                                        </span>
                                                        <span className="block text-xs text-muted-foreground">
                                                            {i.hint}
                                                        </span>
                                                    </span>
                                                </label>
                                            </li>
                                        ))}
                                    </ul>
                                </fieldset>
                            );
                        })}
                    </section>
                </div>
            </div>
        </>
    );
}
