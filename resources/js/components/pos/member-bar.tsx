import { usePage } from '@inertiajs/react';
import { Gift, Star, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '@/components/pos/modal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { rupiah } from '@/lib/format';
import type { Order } from '@/types/pos';

export type MemberConfig = {
    enabled: boolean;
    can_serve: boolean;
    fields: Record<string, 'optional' | 'required'>;
    points_enabled: boolean;
    point_value: number;
    min_redeem: number;
};
type Card = {
    id: number;
    name: string;
    phone: string;
    points: number;
    visits: number;
    total_spent: number;
};

const FIELD_LABEL: Record<string, string> = {
    birth_date: 'Tanggal lahir',
    email: 'Email',
    instagram: 'Instagram',
    tiktok: 'TikTok',
    facebook: 'Facebook',
    gender: 'Jenis kelamin',
    occupation: 'Pekerjaan',
    address: 'Alamat atau kota',
    allergies: 'Alergi atau pantangan',
};

const inputCls =
    'h-11 w-full rounded-lg border bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** Member work inside an open order: find by phone, sign up, spend points. Shown only when the programme is on. */
export function MemberBar({
    order,
    onOrder,
}: {
    order: Order;
    onOrder: (o: Order) => void;
}) {
    const cfg = usePage().props.memberConfig as MemberConfig | undefined;
    const [phone, setPhone] = useState(order.customer_phone ?? '');
    const [found, setFound] = useState<Card | null>(null);
    const [note, setNote] = useState<string | null>(null);
    const [canJoin, setCanJoin] = useState(false);
    const [busy, setBusy] = useState(false);
    const [signup, setSignup] = useState(false);
    const [redeem, setRedeem] = useState(false);

    if (!cfg?.enabled || !cfg.can_serve) {
        return null;
    }

    const fail = (e: unknown) =>
        toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
    const run = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
        setBusy(true);

        try {
            return await fn();
        } catch (e) {
            fail(e);

            return null;
        } finally {
            setBusy(false);
        }
    };

    const lookup = async () => {
        setFound(null);
        setNote(null);
        setCanJoin(false);
        const r = await run(() =>
            api<{
                found: boolean;
                member?: Card;
                eligible?: boolean;
                reason?: string | null;
            }>('POST', '/pos/members/lookup', {
                phone,
                order_id: order.id,
            }),
        );

        if (!r) {
            return;
        }

        if (r.found && r.member) {
            setFound(r.member);
        } else if (r.eligible) {
            setCanJoin(true);
            setNote(t('Belum terdaftar.'));
        } else {
            setNote(r.reason ?? t('Belum bisa jadi member.'));
        }
    };

    const attach = async (id: number) => {
        const r = await run(() =>
            api<{ order: Order }>('POST', `/pos/orders/${order.id}/member`, {
                customer_id: id,
            }),
        );

        if (r) {
            onOrder(r.order);
            setFound(null);
            toast.success(t('Member ditautkan.'));
        }
    };

    const detach = async () => {
        const r = await run(() =>
            api<{ order: Order }>('DELETE', `/pos/orders/${order.id}/member`),
        );

        if (r) {
            onOrder(r.order);
        }
    };

    const unredeem = async () => {
        const r = await run(() =>
            api<{ order: Order }>('DELETE', `/pos/orders/${order.id}/redeem`),
        );

        if (r) {
            onOrder(r.order);
        }
    };

    const m = order.member;

    if (m) {
        return (
            <div className="grid min-w-0 gap-2 rounded-xl border border-primary/30 bg-accent/40 p-3 text-sm">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <p className="flex items-center gap-1.5 font-semibold">
                            <Star className="size-4 text-primary" aria-hidden />
                            <span className="break-words">{m.name}</span>
                        </p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                            {m.phone}
                            {cfg.points_enabled &&
                                ` · ${m.points} ${t('poin')}`}
                        </p>
                    </div>
                    {order.is_editable && (
                        <button
                            type="button"
                            onClick={() => void detach()}
                            disabled={busy}
                            className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted"
                            aria-label={t('Lepas member')}
                        >
                            <X className="size-4" />
                        </button>
                    )}
                </div>
                {cfg.points_enabled && order.is_editable && (
                    <div className="flex flex-wrap items-center gap-2">
                        {order.points_redeemed > 0 ? (
                            <>
                                <span className="text-xs">
                                    {t('Poin dipakai')}: {order.points_redeemed}
                                </span>
                                <Button
                                    variant="outline"
                                    className="h-10"
                                    disabled={busy}
                                    onClick={() => void unredeem()}
                                >
                                    {t('Batalkan tukar poin')}
                                </Button>
                            </>
                        ) : (
                            <Button
                                variant="outline"
                                className="h-10"
                                disabled={m.points < cfg.min_redeem}
                                onClick={() => setRedeem(true)}
                            >
                                <Gift className="size-4" />
                                {m.points < cfg.min_redeem
                                    ? `${t('Minimal')} ${cfg.min_redeem} ${t('poin')}`
                                    : t('Tukar poin')}
                            </Button>
                        )}
                    </div>
                )}
                {redeem && (
                    <RedeemSheet
                        order={order}
                        cfg={cfg}
                        points={m.points}
                        onClose={() => setRedeem(false)}
                        onOrder={onOrder}
                    />
                )}
            </div>
        );
    }

    if (!order.is_editable) {
        return null;
    }

    return (
        <div className="grid min-w-0 gap-2 rounded-xl border p-3 text-sm">
            <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Star className="size-3.5" aria-hidden /> {t('Member')}
            </p>
            <div className="flex gap-2">
                <input
                    type="tel"
                    inputMode="tel"
                    value={phone}
                    onChange={(e) => {
                        setPhone(e.target.value);
                        setFound(null);
                        setNote(null);
                        setCanJoin(false);
                    }}
                    placeholder={t('No. HP member')}
                    className={`${inputCls} min-w-0 flex-1`}
                    maxLength={30}
                />
                <Button
                    className="h-11 shrink-0"
                    disabled={busy || phone.replace(/\D/g, '').length < 9}
                    onClick={() => void lookup()}
                >
                    {t('Cari')}
                </Button>
            </div>
            {found && (
                <div className="flex items-center justify-between gap-2 rounded-lg bg-muted p-2.5">
                    <span className="min-w-0">
                        <b className="block break-words">{found.name}</b>
                        <span className="text-xs text-muted-foreground">
                            {found.visits} {t('kunjungan')}
                            {cfg.points_enabled &&
                                ` · ${found.points} ${t('poin')}`}
                        </span>
                    </span>
                    <Button
                        className="h-10 shrink-0"
                        disabled={busy}
                        onClick={() => void attach(found.id)}
                    >
                        {t('Pakai')}
                    </Button>
                </div>
            )}
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
            {canJoin && (
                <Button
                    variant="outline"
                    className="h-11"
                    onClick={() => setSignup(true)}
                >
                    <UserPlus className="size-4" />
                    {t('Daftarkan sebagai member')}
                </Button>
            )}
            {signup && (
                <SignupSheet
                    order={order}
                    cfg={cfg}
                    phone={phone}
                    onClose={() => setSignup(false)}
                    onOrder={onOrder}
                />
            )}
        </div>
    );
}

function RedeemSheet({
    order,
    cfg,
    points,
    onClose,
    onOrder,
}: {
    order: Order;
    cfg: MemberConfig;
    points: number;
    onClose: () => void;
    onOrder: (o: Order) => void;
}) {
    // Never offer more than the bill itself is worth.
    const most = Math.min(
        points,
        Math.floor(order.grand_total / Math.max(1, cfg.point_value)),
    );
    const [value, setValue] = useState(String(most));
    const [busy, setBusy] = useState(false);
    const n = Number(value) || 0;
    const ok = n >= cfg.min_redeem && n <= most;

    const submit = async () => {
        setBusy(true);

        try {
            const r = await api<{ order: Order }>(
                'POST',
                `/pos/orders/${order.id}/redeem`,
                { points: n },
            );
            onOrder(r.order);
            toast.success(t('Poin ditukar.'));
            onClose();
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={t('Tukar poin')}
            description={`${points} ${t('poin')} · 1 ${t('poin')} = ${rupiah(cfg.point_value)}`}
        >
            <div className="grid gap-4">
                <label className="grid gap-1 text-sm font-medium">
                    {t('Jumlah poin')}
                    <Input
                        className="h-12 text-lg"
                        type="number"
                        inputMode="numeric"
                        min={cfg.min_redeem}
                        max={most}
                        value={value}
                        autoFocus
                        onChange={(e) => setValue(e.target.value)}
                    />
                </label>
                <p className="rounded-lg bg-muted p-3 text-sm">
                    {t('Potongan')}:{' '}
                    <b className="tabular-nums">
                        {rupiah(n * cfg.point_value)}
                    </b>
                    {most < cfg.min_redeem && (
                        <span className="block text-muted-foreground">
                            {t('Tagihan terlalu kecil untuk ditukar poin.')}
                        </span>
                    )}
                </p>
                <Button
                    className="h-12"
                    disabled={!ok || busy}
                    onClick={() => void submit()}
                >
                    {t('Tukar')} {n} {t('poin')}
                </Button>
            </div>
        </Modal>
    );
}

function SignupSheet({
    order,
    cfg,
    phone,
    onClose,
    onOrder,
}: {
    order: Order;
    cfg: MemberConfig;
    phone: string;
    onClose: () => void;
    onOrder: (o: Order) => void;
}) {
    const [f, setF] = useState<Record<string, string>>({
        name: order.customer_name ?? '',
        phone,
    });
    const [consent, setConsent] = useState(false);
    const [busy, setBusy] = useState(false);
    const set = (k: string, v: string) => setF({ ...f, [k]: v });
    const missing = Object.entries(cfg.fields).some(
        ([k, rule]) => rule === 'required' && !(f[k] ?? '').trim(),
    );

    const submit = async () => {
        setBusy(true);

        try {
            const r = await api<{ order: Order }>('POST', '/pos/members', {
                ...f,
                marketing_consent: consent,
                order_id: order.id,
            });
            onOrder(r.order);
            toast.success(t('Member terdaftar.'));
            onClose();
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal open onClose={onClose} title={t('Daftarkan member')}>
            <div className="grid gap-3">
                <label className="grid gap-1 text-sm font-medium">
                    {t('Nama')}
                    <input
                        className={inputCls}
                        value={f.name}
                        autoFocus
                        maxLength={60}
                        onChange={(e) => set('name', e.target.value)}
                    />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                    {t('No. HP')}
                    <input
                        className={inputCls}
                        type="tel"
                        inputMode="tel"
                        value={f.phone}
                        onChange={(e) => set('phone', e.target.value)}
                    />
                </label>
                {Object.entries(cfg.fields).map(([k, rule]) => (
                    <label key={k} className="grid gap-1 text-sm font-medium">
                        {t(FIELD_LABEL[k] ?? k)}
                        {rule === 'required' ? ' *' : ''}
                        {k === 'gender' ? (
                            <select
                                className={inputCls}
                                value={f[k] ?? ''}
                                onChange={(e) => set(k, e.target.value)}
                            >
                                <option value="">-</option>
                                <option value="female">{t('Perempuan')}</option>
                                <option value="male">{t('Laki-laki')}</option>
                            </select>
                        ) : (
                            <input
                                className={inputCls}
                                type={
                                    k === 'birth_date'
                                        ? 'date'
                                        : k === 'email'
                                          ? 'email'
                                          : 'text'
                                }
                                value={f[k] ?? ''}
                                onChange={(e) => set(k, e.target.value)}
                            />
                        )}
                    </label>
                ))}
                <label className="flex items-start gap-2 text-sm">
                    <input
                        type="checkbox"
                        className="mt-0.5 size-5"
                        checked={consent}
                        onChange={(e) => setConsent(e.target.checked)}
                    />
                    {t('Pelanggan setuju dihubungi untuk promo')}
                </label>
                <Button
                    className="h-12"
                    disabled={
                        busy || !f.name.trim() || !f.phone.trim() || missing
                    }
                    onClick={() => void submit()}
                >
                    {t('Daftarkan')}
                </Button>
            </div>
        </Modal>
    );
}
