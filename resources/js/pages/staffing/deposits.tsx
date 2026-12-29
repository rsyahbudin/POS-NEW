import { Head, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { Modal } from '@/components/pos/modal';
import {
    Field,
    MoneyInput,
    PageHeader,
    Select,
    Tabs,
} from '@/components/pos/ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { dateId, rupiah } from '@/lib/format';

type Deposit = {
    id: number;
    code: string;
    name: string;
    phone: string;
    date: string;
    pax: number;
    note: string | null;
    amount: number;
    left: number;
    method: string;
    paid_on: string | null;
    order: string | null;
    open: boolean;
    outcome: string | null;
};
type Method = { id: number; name: string; type: string };
type Props = {
    today: string;
    waiting: Deposit[];
    done: Deposit[];
    methods: Method[];
};

const keep = { preserveScroll: true, preserveState: true };

export default function Deposits({ today, waiting, done, methods }: Props) {
    const [view, setView] = useState<'waiting' | 'done'>('waiting');
    const [query, setQuery] = useState('');
    const [adding, setAdding] = useState(false);
    const [ending, setEnding] = useState<Deposit | null>(null);
    const needle = query.trim().toLowerCase();
    const list = (view === 'waiting' ? waiting : done).filter((d) =>
        `${d.name} ${d.code} ${d.phone}`.toLowerCase().includes(needle),
    );
    const held = waiting.reduce((sum, d) => sum + d.left, 0);

    return (
        <>
            <Head title="DP" />
            <div className="mx-auto grid w-full max-w-[900px] gap-4 p-4 md:p-6">
                <PageHeader
                    title="DP"
                    subtitle={`${rupiah(held)} masih disimpan`}
                    actions={
                        <Button
                            className="h-11"
                            onClick={() => setAdding(true)}
                        >
                            Catat DP
                        </Button>
                    }
                />
                <Tabs
                    value={view}
                    onChange={setView}
                    tabs={[
                        {
                            id: 'waiting',
                            label: `Belum dipakai (${waiting.length})`,
                        },
                        { id: 'done', label: 'Selesai' },
                    ]}
                />
                <Input
                    aria-label="Cari nama, kode, atau nomor WA"
                    placeholder="Cari nama, kode, atau nomor WA"
                    className="h-11"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                />
                {list.length === 0 ? (
                    <p className="rounded-xl border bg-card p-6 text-center text-sm text-muted-foreground">
                        {view === 'waiting'
                            ? 'Belum ada DP. Tekan Catat DP saat uang tamu masuk.'
                            : 'Belum ada DP yang selesai.'}
                    </p>
                ) : (
                    <ul className="divide-y rounded-xl border bg-card">
                        {list.map((d) => (
                            <li
                                key={d.id}
                                className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4"
                            >
                                <div className="min-w-0 flex-1 basis-52">
                                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                                        {d.name}
                                        {d.date === today && d.left > 0 && (
                                            <Badge>Hari ini</Badge>
                                        )}
                                        {d.date < today && d.left > 0 && (
                                            <Badge variant="destructive">
                                                Lewat tanggal
                                            </Badge>
                                        )}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        Datang {dateId(d.date)} · {d.pax} orang
                                        ·{' '}
                                        <a
                                            className="underline underline-offset-2"
                                            href={`https://wa.me/${d.phone}`}
                                            target="_blank"
                                            rel="noreferrer"
                                        >
                                            {d.phone}
                                        </a>
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        {d.code} · {d.method}
                                        {d.paid_on
                                            ? `, ${dateId(d.paid_on)}`
                                            : ''}
                                        {d.order ? ` · ${d.order}` : ''}
                                        {d.note ? ` · ${d.note}` : ''}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <p className="text-lg font-semibold tabular-nums">
                                        {rupiah(d.left > 0 ? d.left : d.amount)}
                                    </p>
                                    <p className="text-sm text-muted-foreground">
                                        {d.left > 0
                                            ? d.left < d.amount
                                                ? `sisa dari ${rupiah(d.amount)}`
                                                : d.open
                                                  ? 'di tagihan terbuka'
                                                  : 'belum dipakai'
                                            : d.outcome === 'returned'
                                              ? 'dikembalikan'
                                              : d.outcome === 'forfeited'
                                                ? 'hangus'
                                                : 'sudah dipakai'}
                                    </p>
                                </div>
                                {d.left > 0 && !d.open && (
                                    <Button
                                        variant="outline"
                                        className="h-11"
                                        onClick={() => setEnding(d)}
                                    >
                                        Batal
                                    </Button>
                                )}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {adding && (
                <AddDeposit
                    today={today}
                    methods={methods}
                    onClose={() => setAdding(false)}
                />
            )}
            {ending && (
                <Modal
                    open
                    onClose={() => setEnding(null)}
                    title={`Batalkan DP ${ending.name}?`}
                    description={`${rupiah(ending.left)} belum dipakai. Pilihan ini tidak bisa diulang.`}
                >
                    <div className="grid gap-2 sm:grid-cols-2">
                        {[true, false].map((back) => (
                            <Button
                                key={String(back)}
                                variant={back ? 'default' : 'outline'}
                                className="h-12"
                                onClick={() =>
                                    router.post(
                                        `/dp/${ending.id}/settle`,
                                        { return: back },
                                        {
                                            ...keep,
                                            onFinish: () => setEnding(null),
                                        },
                                    )
                                }
                            >
                                {back ? 'Uang dikembalikan' : 'DP hangus'}
                            </Button>
                        ))}
                    </div>
                </Modal>
            )}
        </>
    );
}

function AddDeposit({
    today,
    methods,
    onClose,
}: {
    today: string;
    methods: Method[];
    onClose: () => void;
}) {
    const errors = usePage().props.errors as Record<string, string>;
    const [name, setName] = useState('');
    const [phone, setPhone] = useState('');
    const [date, setDate] = useState('');
    const [pax, setPax] = useState('');
    const [amount, setAmount] = useState<number | ''>('');
    const [method, setMethod] = useState(
        String(
            (methods.find((m) => m.type === 'transfer') ?? methods[0])?.id ??
                '',
        ),
    );
    const [paidOn, setPaidOn] = useState(today);
    const [note, setNote] = useState('');
    const [busy, setBusy] = useState(false);
    const cash = methods.find((m) => String(m.id) === method)?.type === 'cash';
    const complete = name && phone && date && pax && amount && method;

    return (
        <Modal open onClose={onClose} title="Catat DP">
            <form
                className="grid gap-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    router.post(
                        '/dp',
                        {
                            name,
                            phone,
                            date,
                            pax,
                            amount,
                            payment_method_id: method,
                            paid_on: cash ? today : paidOn,
                            note,
                        },
                        {
                            ...keep,
                            onStart: () => setBusy(true),
                            onFinish: () => setBusy(false),
                            // a broken rule comes back as a message; keep the form filled then
                            onSuccess: (page) => {
                                const flash = page.props.flash as {
                                    error?: string | null;
                                };

                                if (!flash.error) {
                                    onClose();
                                }
                            },
                        },
                    );
                }}
            >
                <Field label="Nama" error={errors.name}>
                    <Input
                        className="h-11"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                </Field>
                <Field label="Nomor WA" error={errors.phone}>
                    <Input
                        className="h-11"
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                    />
                </Field>
                <div className="grid grid-cols-[1fr_6rem] gap-3">
                    <Field label="Tanggal datang" error={errors.date}>
                        <Input
                            type="date"
                            min={today}
                            className="h-11"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                        />
                    </Field>
                    <Field label="Orang" error={errors.pax}>
                        <Input
                            className="h-11"
                            inputMode="numeric"
                            value={pax}
                            onChange={(e) =>
                                setPax(e.target.value.replace(/\D/g, ''))
                            }
                        />
                    </Field>
                </div>
                <Field label="Jumlah DP" error={errors.amount}>
                    <MoneyInput value={amount} onChange={setAmount} />
                </Field>
                <Field label="Cara bayar">
                    <Select
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                    >
                        {methods.map((m) => (
                            <option key={m.id} value={m.id}>
                                {m.name}
                            </option>
                        ))}
                    </Select>
                </Field>
                {cash ? (
                    <p className="text-sm text-muted-foreground">
                        Uang tunai masuk laci kas shift yang sedang buka.
                    </p>
                ) : (
                    <Field label="Tanggal uang masuk" error={errors.paid_on}>
                        <Input
                            type="date"
                            max={today}
                            className="h-11"
                            value={paidOn}
                            onChange={(e) => setPaidOn(e.target.value)}
                        />
                    </Field>
                )}
                <Field label="Catatan (boleh kosong)" error={errors.note}>
                    <Input
                        className="h-11"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                    />
                </Field>
                <Button
                    type="submit"
                    className="h-12"
                    disabled={!complete || busy}
                >
                    {busy ? 'Menyimpan…' : 'Simpan DP'}
                </Button>
            </form>
        </Modal>
    );
}
