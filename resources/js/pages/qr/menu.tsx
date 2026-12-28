import { Head } from '@inertiajs/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BundleChoices } from '@/components/pos/bundle-choices';
import { ProductArt } from '@/components/pos/product-art';
import {
    bundleExtra,
    bundleLabel,
    bundleNeedsChoice,
    bundleParts,
    bundlePayload,
    bundleProblem,
    initialPicks,
} from '@/lib/bundle';
import type { BundlePayload, BundlePicks } from '@/lib/bundle';
import { initialModifierPicks } from '@/lib/modifiers';
import type { Category, Modifier, Product } from '@/types/pos';

const FAV_SECTION = -1;

/*
 * Public guest page. Kept dependency-light on purpose (no shadcn/Radix, no
 * Echo): the QR bundle budget is 150 KB gzip (PRD 6.2). Live status uses
 * polling of a tiny JSON endpoint; the server stays the source of truth.
 * Visuals follow the Cust-* redesign: ink primary, blue only for info.
 */

type Line = {
    key: string;
    product: Product;
    variantId: number | null;
    modifierIds: number[];
    parts?: BundlePayload;
    qty: number;
    note: string;
    unit: number;
    label: string;
};
type Receipt = { label: string | null; total: number; url: string };

function stored(key: string): string {
    try {
        return localStorage.getItem(key) ?? '';
    } catch {
        return '';
    }
}

function store(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // private mode: the receipt card just does not survive a reload
    }
}

type StatusRound = {
    id: number;
    status: string;
    reject_reason: string | null;
    created_at: string;
    items: {
        name: string;
        qty: number;
        price: number;
        note: string | null;
        modifiers: string[];
        voided: boolean;
    }[];
};
type Venue = {
    logo: string | null;
    banner: string | null;
    tagline: string | null;
    hours: string | null;
    address: string | null;
    phone: string | null;
    instagram: string | null;
    wifi_name: string | null;
    wifi_username: string | null;
    wifi_password: string | null;
    about: string | null;
    whatsapp: string | null;
    tiktok: string | null;
    facebook: string | null;
    website: string | null;
    maps_url: string | null;
    review_url: string | null;
};
type CallState = { status: string; reason: string; at: string } | null;
type QrMember = {
    qr_signup: boolean;
    eligibility: 'all' | 'min_spend' | 'min_visits' | 'staff_only';
    min_spend: number;
    min_visits: number;
    fields: Record<string, 'optional' | 'required'>;
    points_enabled: boolean;
    points_per: number;
    point_value: number;
    min_redeem: number;
};
type MemberResult = {
    status: 'joined' | 'not_eligible';
    message: string | null;
    name: string | null;
    points: number | null;
} | null;
type Status = {
    order?: string | null;
    rounds: StatusRound[];
    total: number;
    call?: CallState;
    member?: { name: string; points: number | null } | null;
};
type PayChoice = 'qris' | 'kasir';
type Open = 'cart' | 'pay' | 'status' | 'info' | null;

type Props = {
    token: string;
    table: { name: string; public_id: string };
    outlet: string | null;
    venue: Venue;
    menu: Category[];
    outletId: number;
    autoConfirm: boolean;
    reviewPopup: boolean;
    qris: boolean;
    status: Status;
    call: { enabled: boolean; reasons: Record<string, string> };
    kds: boolean;
    member?: QrMember;
};

/** Small line icons (24px grid, 2px stroke) so the guest page needs no icon library and no emoji. */
const ICONS = {
    bell: [
        'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9',
        'M10.3 21a1.94 1.94 0 0 0 3.4 0',
    ],
    clock: ['M12 6v6l4 2', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18'],
    info: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18', 'M12 16v-4', 'M12 8h.01'],
    search: ['m21 21-4.3-4.3', 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16'],
    close: ['M18 6 6 18', 'm6 6 12 12'],
    check: ['M20 6 9 17l-5-5'],
    user: [
        'M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2',
        'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    ],
    phone: [
        'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z',
    ],
    star: [
        'M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.9L12 17.8 5.8 21.1 7 14.2 2 9.3l6.9-1z',
    ],
    mail: [
        'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
        'm22 7-10 6L2 7',
    ],
    cal: [
        'M8 2v4',
        'M16 2v4',
        'M3 10h18',
        'M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
    ],
    at: [
        'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
        'M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8',
    ],
    list: ['M4 6h16', 'M4 12h16', 'M4 18h10'],
    grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
    back: ['M15 18l-6-6 6-6'],
    qr: [
        'M4 4h6v6H4z',
        'M14 4h6v6h-6z',
        'M4 14h6v6H4z',
        'M14 14h2.5v2.5H14z',
        'M18.5 14H21v2.5',
        'M14 18.5h2.5V21',
        'M18.5 18.5H21V21',
    ],
    cash: [
        'M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
        'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    ],
} as const;

function Ico({
    name,
    className = 'size-4',
}: {
    name: keyof typeof ICONS;
    className?: string;
}) {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 ${className}`}
            aria-hidden
        >
            {ICONS[name].map((d) => (
                <path key={d} d={d} />
            ))}
        </svg>
    );
}

const rp = (n: number) => `Rp${Math.trunc(n).toLocaleString('id-ID')}`;

/** ProductArt follows the app theme; the guest page stays light. */
const artLight = 'dark:bg-[var(--art-bg)] dark:text-[var(--art-ink)]';

const inkBtn =
    'flex h-14 w-full items-center justify-center rounded-[14px] bg-[#0F1115] px-4 text-center text-base font-bold text-white disabled:opacity-50';
const lineBtn =
    'flex h-12 w-full items-center justify-center rounded-[14px] border border-[#D5D9E0] bg-white px-4 text-[15px] font-semibold text-[#0F1115] disabled:opacity-50';

function xsrf(): string {
    const m = document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]+)/);

    return m ? decodeURIComponent(m[1]) : '';
}

/** `crypto.randomUUID` is missing on some mobile browsers and non-secure origins. */
function uuid(): string {
    const c = globalThis.crypto;

    if (c && typeof c.randomUUID === 'function') {
        return c.randomUUID();
    }

    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
        const n = Math.floor(Math.random() * 16);
        const v = ch === 'x' ? n : (n & 0x3) | 0x8;

        return v.toString(16);
    });
}

function enteredFlag(): boolean {
    try {
        return sessionStorage.getItem('qr.entered') === '1';
    } catch {
        return false;
    }
}

function setEnteredFlag(on: boolean) {
    try {
        if (on) {
            sessionStorage.setItem('qr.entered', '1');
        } else {
            sessionStorage.removeItem('qr.entered');
        }
    } catch {
        // private mode
    }
}

function canPayQris(qris: boolean, status: Status): boolean {
    return (
        qris &&
        status.rounds.length > 0 &&
        status.rounds.every((r) => r.status !== 'Menunggu Konfirmasi') &&
        status.rounds.some((r) => r.status !== 'Ditolak')
    );
}

function monogram(name: string | null): string {
    const ch = (name ?? '').trim().charAt(0).toUpperCase();

    return ch || '•';
}

/** wa.me wants the number in international form: 0812... becomes 62812... */
function waLink(raw: string): string {
    let d = raw.replace(/\D/g, '');
    if (d.startsWith('0')) {
        d = `62${d.slice(1)}`;
    }

    return `https://wa.me/${d}`;
}

function mapsHref(outlet: string | null, venue: Venue): string | null {
    if (venue.maps_url) {
        return venue.maps_url;
    }

    if (!venue.address) {
        return null;
    }

    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${outlet ?? ''} ${venue.address}`)}`;
}

function lineExtra(line: Line): string {
    if (!line.label.startsWith(line.product.name)) {
        return line.label;
    }

    return line.label
        .slice(line.product.name.length)
        .replace(/^[\s·]+/, '')
        .trim();
}

export default function QrMenu({
    token,
    table,
    outlet,
    venue,
    menu: initialMenu,
    status: initialStatus,
    autoConfirm,
    reviewPopup,
    qris,
    call,
    kds,
    member,
}: Props) {
    const [menu, setMenu] = useState(initialMenu);
    const [cart, setCart] = useState<Line[]>([]);
    const [status, setStatus] = useState<Status>(initialStatus);
    const [name, setName] = useState(() => {
        try {
            return localStorage.getItem('qr.name') ?? '';
        } catch {
            return '';
        }
    });
    const [phone, setPhone] = useState(() => {
        try {
            return localStorage.getItem('qr.phone') ?? '';
        } catch {
            return '';
        }
    });
    const [joinMember, setJoinMember] = useState(false);
    const [memberData, setMemberData] = useState<Record<string, string>>({});
    const [consent, setConsent] = useState(false);
    const [knownMember, setKnownMember] = useState(false);
    const [memberResult, setMemberResult] = useState<MemberResult>(null);
    const [picking, setPicking] = useState<Product | null>(null);
    const [entered, setEntered] = useState(enteredFlag);
    const [open, setOpen] = useState<Open>(null);
    const [payChoice, setPayChoice] = useState<PayChoice>('qris');
    const [payFocus, setPayFocus] = useState<PayChoice | null>(null);
    const [qrisPane, setQrisPane] = useState(false);
    const [qrisPaid, setQrisPaid] = useState(false);
    const hasInfo = !!(
        venue.address ||
        venue.phone ||
        venue.instagram ||
        venue.wifi_name ||
        venue.about ||
        venue.whatsapp ||
        venue.tiktok ||
        venue.facebook ||
        venue.website ||
        venue.review_url
    );
    const [review, setReview] = useState(false);
    const [cat, setCat] = useState<number | 'all'>('all');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [done, setDone] = useState(false);
    const submitting = useRef(false);
    const chips = useRef<HTMLElement | null>(null);
    const seenStatus = useRef(initialStatus);
    if (status.rounds.length > 0) {
        seenStatus.current = status;
    }

    const lock = useRef(0);
    const goTo = (id: number) => {
        lock.current = Date.now() + 1500; // the scroll we start must not hand the highlight to another category
        setCat(id);
        document.getElementById(`cat-${id}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
        });
    };

    // The order this phone is following, kept so its receipt stays downloadable after payment closes the table.
    const orderRef = useRef(initialStatus.order ?? stored('qr.order'));
    const [receipts, setReceipts] = useState<Receipt[]>([]);

    const refresh = useCallback(async () => {
        try {
            const res = await fetch(
                `/m/${token}/status?order=${orderRef.current}`,
                {
                    headers: { Accept: 'application/json' },
                },
            );

            if (res.ok) {
                const next = await res.json();

                if (next.order && next.order !== orderRef.current) {
                    orderRef.current = next.order;
                    setReceipts([]);
                } else {
                    setReceipts(next.receipts ?? []);
                }

                if (orderRef.current) {
                    store('qr.order', orderRef.current);
                }

                setStatus(next);
            }
        } catch {
            // offline: keep showing last known status
        }
    }, [token]);

    useEffect(() => {
        void refresh();
        const id = window.setInterval(() => void refresh(), 6000);

        return () => window.clearInterval(id);
    }, [refresh]);

    const [q, setQ] = useState('');
    const [view, setViewState] = useState<'list' | 'grid'>(() => {
        try {
            const saved = localStorage.getItem('qr.view');

            if (saved === 'list' || saved === 'grid') {
                return saved;
            }
        } catch {
            // private mode: fall through to the default
        }

        return 'list';
    });
    const setView = (v: 'list' | 'grid') => {
        setViewState(v);

        try {
            localStorage.setItem('qr.view', v);
        } catch {
            // ignore
        }
    };
    const tintOf = useMemo(
        () => new Map(menu.map((c, i) => [c.id, i] as const)),
        [menu],
    );
    const sections = useMemo(() => {
        const words = q.toLowerCase().split(/\s+/).filter(Boolean);
        const match = (p: Product) =>
            words.every((w) =>
                `${p.name} ${p.description ?? ''}`.toLowerCase().includes(w),
            );
        const cats = menu
            .map((c) => ({
                ...c,
                products: c.products.filter(match),
            }))
            .filter((c) => c.products.length > 0);
        const favs: Product[] = [];
        const seen = new Set<number>();
        for (const c of cats) {
            for (const p of c.products) {
                if (p.is_favorite && !seen.has(p.id)) {
                    seen.add(p.id);
                    favs.push(p);
                }
            }
        }

        return favs.length > 0
            ? [{ id: FAV_SECTION, name: 'Favorit', products: favs }, ...cats]
            : cats;
    }, [menu, q]);

    useEffect(() => {
        if (
            sections.length > 0 &&
            !sections.some((section) => section.id === cat)
        ) {
            setCat(sections[0].id);
        }
    }, [sections, cat]);

    // highlight the chip of the category being read
    useEffect(() => {
        if (!entered) {
            return;
        }

        const els = document.querySelectorAll<HTMLElement>('[data-cat]');
        const io = new IntersectionObserver(
            (entries) => {
                const top = entries
                    .filter((e) => e.isIntersecting)
                    .sort(
                        (a, b) =>
                            a.boundingClientRect.top - b.boundingClientRect.top,
                    )[0];

                if (top && Date.now() > lock.current) {
                    setCat(Number((top.target as HTMLElement).dataset.cat));
                }
            },
            { rootMargin: '-120px 0px -60% 0px' },
        );
        els.forEach((el) => io.observe(el));

        return () => io.disconnect();
    }, [sections, entered]);
    // keep the chip of the category being read in view, however many categories there are
    useEffect(() => {
        const bar = chips.current;
        const chip = bar?.querySelector<HTMLElement>(`[data-chip="${cat}"]`);

        if (bar && chip) {
            bar.scrollTo({
                left:
                    chip.offsetLeft - (bar.clientWidth - chip.clientWidth) / 2,
                behavior: 'smooth',
            });
        }
    }, [cat, entered]);
    const total = cart.reduce((s, l) => s + l.unit * l.qty, 0);
    const count = cart.reduce((s, l) => s + l.qty, 0);
    const payable = canPayQris(qris, status);
    const preferQris = payFocus === 'qris' || (payFocus !== 'kasir' && payable);
    const showQris = qrisPane || (preferQris && payable);
    const closed =
        status.rounds.length === 0 && seenStatus.current.rounds.length > 0;
    const shown = status.rounds.length > 0 ? status : seenStatus.current;

    useEffect(() => {
        if (open === 'status' && preferQris && payable) {
            setQrisPane(true);
        }
    }, [open, preferQris, payable]);

    const add = (line: Line) =>
        setCart((c) => {
            const same = c.find(
                (x) =>
                    x.product.id === line.product.id &&
                    x.variantId === line.variantId &&
                    x.note === line.note &&
                    [...x.modifierIds].sort((a, b) => a - b).join() ===
                        [...line.modifierIds].sort((a, b) => a - b).join(),
            );

            return same
                ? c.map((x) =>
                      x === same ? { ...x, qty: x.qty + line.qty } : x,
                  )
                : [...c, line];
        });

    /** Quick +/- on a menu row for products without options. */
    const bump = (p: Product, delta: 1 | -1) =>
        setCart((c) => {
            const idx = c.findIndex((l) => l.product.id === p.id);

            if (delta === 1) {
                return idx >= 0
                    ? c.map((l, i) =>
                          i === idx
                              ? { ...l, qty: Math.min(20, l.qty + 1) }
                              : l,
                      )
                    : [
                          ...c,
                          {
                              key: uuid(),
                              product: p,
                              variantId: null,
                              modifierIds: [],
                              qty: 1,
                              note: '',
                              unit: p.price,
                              label: p.name,
                          },
                      ];
            }

            if (idx < 0) {
                return c;
            }

            return c[idx].qty <= 1
                ? c.filter((_, i) => i !== idx)
                : c.map((l, i) => (i === idx ? { ...l, qty: l.qty - 1 } : l));
        });

    const submit = async () => {
        if (
            submitting.current ||
            cart.length === 0 ||
            name.trim() === '' ||
            memberInvalid
        ) {
            return;
        }

        submitting.current = true;
        setBusy(true);
        setError('');

        try {
            const res = await fetch(`/m/${token}/order`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'Content-Type': 'application/json',
                    'X-XSRF-TOKEN': xsrf(),
                },
                body: JSON.stringify({
                    customer_name: name.trim(),
                    customer_phone: phone.trim() || null,
                    member: joining
                        ? {
                              join: true,
                              marketing_consent: knownMember ? false : consent,
                              ...Object.fromEntries(
                                  (knownMember
                                      ? []
                                      : Object.entries(memberData)
                                  ).filter(
                                      ([k, v]) => member?.fields[k] && v.trim(),
                                  ),
                              ),
                          }
                        : undefined,
                    items: cart.map((l) => ({
                        product_id: l.product.id,
                        variant_id: l.variantId,
                        modifier_ids: l.modifierIds,
                        parts: l.parts,
                        qty: l.qty,
                        note: l.note || null,
                    })),
                }),
            });
            const data = await res.json();

            if (!res.ok) {
                const first = data.errors
                    ? (Object.values(data.errors)[0] as string[])[0]
                    : null;
                throw new Error(
                    first ?? data.message ?? 'Gagal mengirim pesanan.',
                );
            }

            try {
                localStorage.setItem('qr.name', name.trim());
                if (phone.trim() !== '') {
                    localStorage.setItem('qr.phone', phone.trim());
                }
            } catch {
                // ignore
            }

            setMemberResult((data.member as MemberResult) ?? null);
            const next = data.status as Status;
            const choice: PayChoice = qris ? payChoice : 'kasir';
            setCart([]);
            setStatus(next);
            setPayFocus(choice);
            setQrisPane(choice === 'qris' && canPayQris(qris, next));
            setQrisPaid(false);
            setDone(true);
            setOpen('status');
            if (reviewPopup && venue.review_url) {
                let shownReview = false;
                try {
                    const at = Number(
                        localStorage.getItem('qr.review.at') ?? 0,
                    );
                    shownReview = Date.now() - at < 12 * 3600 * 1000;
                } catch {
                    // ignore
                }
                if (!shownReview) {
                    setTimeout(() => setReview(true), 1800);
                }
            }
        } catch (e) {
            setError(
                e instanceof Error ? e.message : 'Gagal mengirim pesanan.',
            );
        } finally {
            submitting.current = false;
            setBusy(false);
        }
    };

    // Sold-out items disappear from the menu without a reload.
    useEffect(() => {
        const id = window.setInterval(() => {
            router_reload_menu();
        }, 30000);

        function router_reload_menu() {
            fetch(window.location.href, {
                headers: {
                    'X-Inertia': 'true',
                    'X-Inertia-Partial-Component': 'qr/menu',
                    'X-Inertia-Partial-Data': 'menu',
                    Accept: 'text/html, application/xhtml+xml',
                    'X-Requested-With': 'XMLHttpRequest',
                },
            })
                .then((r) => (r.ok ? r.json() : null))
                .then((p) => p?.props?.menu && setMenu(p.props.menu))
                .catch(() => undefined);
        }

        return () => window.clearInterval(id);
    }, []);

    const enterMenu = () => {
        setEnteredFlag(true);
        setEntered(true);
    };
    const leaveMenu = () => {
        setEnteredFlag(false);
        setEntered(false);
        setOpen(null);
    };
    const closeStatus = () => {
        setOpen(null);
        setDone(false);
        setQrisPaid(false);
        setQrisPane(false);
    };
    const continueFromCart = () => {
        if (busy || cart.length === 0 || name.trim() === '' || memberInvalid) {
            return;
        }

        if (qris) {
            setError('');
            setOpen('pay');

            return;
        }

        void submit();
    };

    const lastStatus = status.rounds[status.rounds.length - 1]?.status;
    const kasirCard =
        !showQris &&
        !closed &&
        !preferQris &&
        shown.rounds.some((r) => r.status !== 'Ditolak');
    const priceOf = (p: Product) =>
        p.variants.length > 1
            ? `dari ${rp(Math.min(...p.variants.map((v) => v.price)))}`
            : rp(p.price);
    const spendShort =
        member?.eligibility === 'min_spend'
            ? Math.max(0, member.min_spend - total)
            : 0;
    const joining =
        joinMember && !!member?.qr_signup && (knownMember || spendShort === 0);
    const memberInvalid =
        joining &&
        (phone.replace(/\D/g, '').length < 9 ||
            (!knownMember &&
                Object.entries(member?.fields ?? {}).some(
                    ([k, rule]) =>
                        rule === 'required' && !(memberData[k] ?? '').trim(),
                )));
    const guestLabel = name.trim()
        ? `Meja ${table.name} · ${name.trim()}`
        : `Meja ${table.name}`;
    const statusTitle = qrisPaid
        ? 'Pembayaran berhasil'
        : showQris
          ? 'Bayar dengan QRIS'
          : 'Pesanan terkirim';

    return (
        <>
            <Head title={`${entered ? 'Menu' : 'Meja'} · ${table.name}`} />
            <div
                className="qr-cust min-h-dvh bg-white font-sans text-[#0F1115] antialiased"
                style={{ colorScheme: 'light' }}
            >
                <div className="mx-auto min-h-dvh w-full max-w-lg">
                    {entered ? (
                        <>
                            <header className="flex items-center gap-1 px-4 pt-2.5 pb-2">
                                <button
                                    type="button"
                                    onClick={leaveMenu}
                                    aria-label="Kembali"
                                    className="-ml-2.5 grid size-11 place-items-center"
                                >
                                    <Ico name="back" className="size-[22px]" />
                                </button>
                                <span className="text-[17px] font-bold">
                                    Menu
                                </span>
                                <TableChip
                                    name={table.name}
                                    className="ml-auto"
                                />
                            </header>

                            {venue.banner && (
                                <div className="px-4 pb-3">
                                    <div className="relative h-[140px] overflow-hidden rounded-2xl bg-[#E8EAEE]">
                                        <img
                                            src={venue.banner}
                                            alt=""
                                            className="size-full object-cover"
                                        />
                                        {venue.tagline && (
                                            <span className="absolute bottom-3 left-3 max-w-[85%] rounded-[10px] bg-white px-3 py-2 text-[13px] font-bold shadow-[0_2px_8px_rgba(15,17,21,0.12)]">
                                                {venue.tagline}
                                            </span>
                                        )}
                                    </div>
                                </div>
                            )}

                            <div className="sticky top-0 z-10 flex flex-col gap-2.5 bg-white px-4 pt-1 pb-2.5">
                                <label className="flex h-12 items-center gap-2.5 rounded-xl bg-[#F5F6F8] px-3.5 text-[#5B616E]">
                                    <Ico name="search" className="size-5" />
                                    <input
                                        type="search"
                                        value={q}
                                        onChange={(e) => setQ(e.target.value)}
                                        placeholder="Cari menu…"
                                        aria-label="Cari menu"
                                        className="min-w-0 flex-1 bg-transparent text-base text-[#0F1115] outline-none placeholder:text-[#5B616E]"
                                    />
                                </label>
                                <div className="flex items-center gap-2">
                                    <nav
                                        ref={chips}
                                        className="flex min-w-0 flex-1 [scrollbar-width:none] gap-2 overflow-x-auto"
                                        aria-label="Kategori"
                                    >
                                        {sections.map((c) => (
                                            <button
                                                key={c.id}
                                                type="button"
                                                data-chip={c.id}
                                                onClick={() => goTo(c.id)}
                                                aria-pressed={cat === c.id}
                                                className={`inline-flex h-11 shrink-0 items-center rounded-full border px-4 text-sm font-medium ${cat === c.id ? 'border-[#0F1115] bg-[#0F1115] font-semibold text-white' : 'border-[#E4E6EB] bg-white text-[#2A2E36]'}`}
                                            >
                                                {c.name}
                                            </button>
                                        ))}
                                    </nav>
                                    <div
                                        role="group"
                                        aria-label="Tampilan menu"
                                        className="flex shrink-0 rounded-xl bg-[#F5F6F8] p-0.5"
                                    >
                                        {(['list', 'grid'] as const).map(
                                            (v) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    onClick={() => setView(v)}
                                                    aria-pressed={view === v}
                                                    aria-label={
                                                        v === 'grid'
                                                            ? 'Tampilan foto'
                                                            : 'Tampilan daftar'
                                                    }
                                                    className={`grid size-11 place-items-center rounded-[10px] ${view === v ? 'bg-white text-[#0F1115] shadow-sm' : 'text-[#5B616E]'}`}
                                                >
                                                    <Ico
                                                        name={
                                                            v === 'grid'
                                                                ? 'grid'
                                                                : 'list'
                                                        }
                                                        className="size-[18px]"
                                                    />
                                                </button>
                                            ),
                                        )}
                                    </div>
                                </div>
                            </div>

                            <main className="px-4 pb-40">
                                {receipts.map((r) => (
                                    <a
                                        key={r.url}
                                        href={r.url}
                                        download
                                        className="mt-3 flex min-h-14 items-center justify-between gap-3 rounded-2xl border border-[#BBE5C8] bg-[#F0FBF3] px-4 py-2.5"
                                    >
                                        <span className="text-sm">
                                            <span className="block font-bold text-[#15803D]">
                                                Lunas {r.label ?? ''}
                                            </span>
                                            <span className="text-[#4A505C] tabular-nums">
                                                {rp(r.total)}
                                            </span>
                                        </span>
                                        <span className="text-sm font-bold underline">
                                            Unduh struk
                                        </span>
                                    </a>
                                ))}
                                {sections.map((c) => (
                                    <section
                                        key={c.id}
                                        id={`cat-${c.id}`}
                                        data-cat={c.id}
                                        className="scroll-mt-32 pt-4"
                                    >
                                        <h2 className="font-sans text-[15px] font-bold">
                                            {c.name}{' '}
                                            <span className="font-medium text-[#5B616E]">
                                                {c.products.length}
                                            </span>
                                        </h2>
                                        <ul
                                            className={
                                                view === 'grid'
                                                    ? 'mt-3 grid grid-cols-2 gap-3'
                                                    : 'mt-1'
                                            }
                                        >
                                            {c.products.map((p) => {
                                                const hasOptions =
                                                    p.variants.length > 0 ||
                                                    p.modifier_groups.length >
                                                        0 ||
                                                    bundleNeedsChoice(p);
                                                const out = !p.is_available;
                                                const inCart = cart
                                                    .filter(
                                                        (l) =>
                                                            l.product.id ===
                                                            p.id,
                                                    )
                                                    .reduce(
                                                        (a, l) => a + l.qty,
                                                        0,
                                                    );
                                                const control = (
                                                    <ItemControl
                                                        name={p.name}
                                                        out={out}
                                                        hasOptions={hasOptions}
                                                        inCart={inCart}
                                                        onPick={() =>
                                                            setPicking(p)
                                                        }
                                                        onBump={(d) =>
                                                            bump(p, d)
                                                        }
                                                    />
                                                );

                                                if (view === 'grid') {
                                                    return (
                                                        <li
                                                            key={p.id}
                                                            className="flex min-w-0 flex-col gap-2"
                                                        >
                                                            <div
                                                                className={`aspect-square overflow-hidden rounded-xl bg-[#EEF0F3] ${out ? 'opacity-60' : ''}`}
                                                            >
                                                                <ProductArt
                                                                    name={
                                                                        p.name
                                                                    }
                                                                    image={
                                                                        p.image
                                                                    }
                                                                    tint={
                                                                        tintOf.get(
                                                                            c.id,
                                                                        ) ?? 0
                                                                    }
                                                                    className={
                                                                        artLight
                                                                    }
                                                                />
                                                            </div>
                                                            <h3
                                                                className={`font-sans text-[15px] leading-snug font-semibold break-words ${out ? 'text-[#4A505C]' : ''}`}
                                                            >
                                                                {p.name}
                                                            </h3>
                                                            <p
                                                                className={`text-[15px] font-semibold break-words tabular-nums ${out ? 'text-[#4A505C]' : ''}`}
                                                            >
                                                                {priceOf(p)}
                                                            </p>
                                                            <div className="mt-auto">
                                                                {control}
                                                            </div>
                                                        </li>
                                                    );
                                                }

                                                return (
                                                    <li
                                                        key={p.id}
                                                        className="flex items-center gap-3 border-b border-[#F0F1F3] py-3"
                                                    >
                                                        <div
                                                            className={`size-[84px] shrink-0 overflow-hidden rounded-xl bg-[#EEF0F3] ${out ? 'opacity-60' : ''}`}
                                                        >
                                                            <ProductArt
                                                                name={p.name}
                                                                image={p.image}
                                                                tint={
                                                                    tintOf.get(
                                                                        c.id,
                                                                    ) ?? 0
                                                                }
                                                                className={
                                                                    artLight
                                                                }
                                                            />
                                                        </div>
                                                        <div className="min-w-0 flex-1">
                                                            <h3
                                                                className={`font-sans text-[15px] leading-snug font-semibold break-words ${out ? 'text-[#4A505C]' : ''}`}
                                                            >
                                                                {p.name}
                                                            </h3>
                                                            {p.description && (
                                                                <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[#5B616E]">
                                                                    {
                                                                        p.description
                                                                    }
                                                                </p>
                                                            )}
                                                            <p
                                                                className={`mt-1 text-[15px] font-semibold tabular-nums ${out ? 'text-[#4A505C]' : ''}`}
                                                            >
                                                                {priceOf(p)}
                                                            </p>
                                                        </div>
                                                        {control}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </section>
                                ))}
                                {sections.length === 0 && (
                                    <p className="py-16 text-center text-sm text-[#5B616E]">
                                        {q
                                            ? 'Menu tidak ditemukan.'
                                            : 'Menu belum tersedia.'}
                                    </p>
                                )}
                            </main>

                            <div
                                className={`fixed bottom-0 left-1/2 z-20 w-full max-w-lg -translate-x-1/2 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] ${status.rounds.length === 0 && count === 0 ? 'hidden' : 'grid gap-2'}`}
                            >
                                {status.rounds.length > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setOpen('status')}
                                        className="flex h-12 items-center justify-between rounded-[14px] border border-[#E4E6EB] bg-white px-4 text-sm font-semibold shadow-[0_8px_24px_rgba(15,17,21,0.12)]"
                                    >
                                        <span className="flex items-center gap-2">
                                            <span
                                                aria-hidden
                                                className={`size-2.5 rounded-full ${lastStatus === 'Siap' || (!kds && lastStatus === 'Diterima') ? 'bg-[#146C34]' : lastStatus === 'Ditolak' ? 'bg-[#B42318]' : 'animate-pulse bg-[#D9A400]'}`}
                                            />
                                            Lihat status pesanan
                                        </span>
                                        <span className="text-[#5B616E] tabular-nums">
                                            {rp(status.total)}
                                        </span>
                                    </button>
                                )}
                                {count > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setOpen('cart')}
                                        className="flex h-[60px] items-center gap-3 rounded-2xl bg-[#0F1115] px-4 text-white shadow-[0_10px_28px_rgba(15,17,21,0.25)]"
                                    >
                                        <span className="grid h-8 min-w-8 place-items-center rounded-full bg-white/15 px-2 text-sm font-bold tabular-nums">
                                            {count}
                                        </span>
                                        <span className="text-[15px] font-semibold">
                                            Lihat keranjang
                                        </span>
                                        <span className="ml-auto font-display text-[19px] font-semibold tabular-nums">
                                            {rp(total)}
                                        </span>
                                    </button>
                                )}
                            </div>
                        </>
                    ) : (
                        <Welcome
                            outlet={outlet}
                            venue={venue}
                            tableName={table.name}
                            qris={qris}
                            hasInfo={hasInfo}
                            onEnter={enterMenu}
                            onInfo={() => setOpen('info')}
                            call={
                                call.enabled ? (
                                    <CallWaiter
                                        token={token}
                                        reasons={call.reasons}
                                        state={status.call ?? null}
                                        onState={(c) =>
                                            setStatus((s) => ({
                                                ...s,
                                                call: c,
                                            }))
                                        }
                                    />
                                ) : null
                            }
                        />
                    )}
                </div>

                {open === 'cart' && (
                    <Screen
                        title="Keranjang"
                        tableName={table.name}
                        onBack={() => setOpen(null)}
                        footer={
                            <>
                                {error && <Alert>{error}</Alert>}
                                <button
                                    type="button"
                                    disabled={
                                        busy ||
                                        name.trim() === '' ||
                                        !!memberInvalid ||
                                        cart.length === 0
                                    }
                                    onClick={continueFromCart}
                                    className={inkBtn}
                                >
                                    {busy
                                        ? 'Mengirim…'
                                        : qris
                                          ? 'Lanjut ke pembayaran'
                                          : `Kirim pesanan · ${rp(total)}`}
                                </button>
                            </>
                        }
                    >
                        <div className="px-4">
                            <ul>
                                {cart.map((l) => {
                                    const extra = lineExtra(l);

                                    return (
                                        <li
                                            key={l.key}
                                            className="border-b border-[#F0F1F3] py-3.5"
                                        >
                                            <div className="flex items-center gap-2.5">
                                                <div className="size-14 shrink-0 overflow-hidden rounded-[10px] bg-[#EEF0F3]">
                                                    <ProductArt
                                                        name={l.product.name}
                                                        image={l.product.image}
                                                        tint={
                                                            tintOf.get(
                                                                l.product.id,
                                                            ) ?? 0
                                                        }
                                                        className={artLight}
                                                    />
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-[15px] leading-snug font-semibold">
                                                        {l.product.name}
                                                    </p>
                                                    {extra && (
                                                        <p className="text-[13px] leading-snug text-[#5B616E]">
                                                            {extra}
                                                        </p>
                                                    )}
                                                    <p className="text-sm font-medium tabular-nums">
                                                        {rp(l.unit * l.qty)}
                                                    </p>
                                                </div>
                                                <Stepper
                                                    qty={l.qty}
                                                    onDec={() =>
                                                        setCart((c) =>
                                                            l.qty <= 1
                                                                ? c.filter(
                                                                      (x) =>
                                                                          x.key !==
                                                                          l.key,
                                                                  )
                                                                : c.map((x) =>
                                                                      x.key ===
                                                                      l.key
                                                                          ? {
                                                                                ...x,
                                                                                qty:
                                                                                    x.qty -
                                                                                    1,
                                                                            }
                                                                          : x,
                                                                  ),
                                                        )
                                                    }
                                                    onInc={() =>
                                                        setCart((c) =>
                                                            c.map((x) =>
                                                                x.key === l.key
                                                                    ? {
                                                                          ...x,
                                                                          qty: Math.min(
                                                                              20,
                                                                              x.qty +
                                                                                  1,
                                                                          ),
                                                                      }
                                                                    : x,
                                                            ),
                                                        )
                                                    }
                                                />
                                            </div>
                                            <input
                                                value={l.note}
                                                maxLength={120}
                                                placeholder="Catatan, opsional"
                                                aria-label={`Catatan ${l.product.name}`}
                                                onChange={(e) =>
                                                    setCart((c) =>
                                                        c.map((x) =>
                                                            x.key === l.key
                                                                ? {
                                                                      ...x,
                                                                      note: e
                                                                          .target
                                                                          .value,
                                                                  }
                                                                : x,
                                                        ),
                                                    )
                                                }
                                                className="mt-2 h-12 w-full rounded-xl border border-[#D5D9E0] px-3.5 text-base outline-none placeholder:text-[#5B616E]"
                                            />
                                        </li>
                                    );
                                })}
                            </ul>
                            <button
                                type="button"
                                onClick={() => setOpen(null)}
                                className="flex h-12 items-center text-sm font-semibold text-[#2340D9]"
                            >
                                + Tambah menu lain
                            </button>
                            <section
                                aria-labelledby="qr-guest-title"
                                className="mt-3 mb-4 rounded-2xl border border-[#E3E6EC] bg-white p-4 shadow-[0_1px_2px_rgba(15,17,21,0.04)]"
                            >
                                <div className="mb-4 flex items-center gap-3">
                                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#EEF1FE] text-[#2340D9]">
                                        <Ico name="user" className="size-5" />
                                    </span>
                                    <div className="min-w-0">
                                        <h2
                                            id="qr-guest-title"
                                            className="text-base leading-tight font-semibold"
                                        >
                                            Data pemesan
                                        </h2>
                                        <p className="text-[13px] leading-snug text-[#5B616E]">
                                            Supaya waiter tahu ke mana mengantar
                                            pesanan.
                                        </p>
                                    </div>
                                </div>
                                <div className="grid gap-4">
                                    <GuestField
                                        id="qr-guest-name"
                                        label="Nama panggilan"
                                        icon="user"
                                        required
                                        value={name}
                                        onChange={setName}
                                        maxLength={40}
                                        placeholder="Contoh: Andi"
                                        autoComplete="given-name"
                                    />
                                    <GuestField
                                        id="qr-guest-phone"
                                        label="Nomor WhatsApp"
                                        icon="phone"
                                        required={joining}
                                        value={phone}
                                        onChange={setPhone}
                                        maxLength={30}
                                        placeholder="08xx xxxx xxxx"
                                        type="tel"
                                        autoComplete="tel"
                                        hint={
                                            joining
                                                ? 'Dipakai untuk mengenali member kamu.'
                                                : undefined
                                        }
                                    />
                                </div>
                            </section>
                            {member?.qr_signup && (
                                <QrMemberBox
                                    member={member}
                                    spendShort={spendShort}
                                    joining={joinMember}
                                    onJoining={setJoinMember}
                                    data={memberData}
                                    onData={setMemberData}
                                    consent={consent}
                                    onConsent={setConsent}
                                    known={knownMember}
                                    onKnown={setKnownMember}
                                />
                            )}
                            <div className="mb-4 flex flex-col gap-1.5 rounded-[14px] bg-[#F5F6F8] p-3.5 text-sm text-[#4A505C]">
                                <div className="flex justify-between">
                                    <span>Harga menu</span>
                                    <span className="tabular-nums">
                                        {rp(total)}
                                    </span>
                                </div>
                                <div className="flex items-baseline justify-between text-[#0F1115]">
                                    <span className="text-[15px] font-semibold">
                                        Total
                                    </span>
                                    <span className="font-display text-2xl font-semibold tabular-nums">
                                        {rp(total)}
                                    </span>
                                </div>
                            </div>
                            <p className="pb-4 text-[13px] leading-snug text-[#5B616E]">
                                {autoConfirm
                                    ? 'Pesanan langsung diteruskan ke dapur.'
                                    : 'Pesanan dikonfirmasi kasir dulu sebelum dibuat.'}{' '}
                                Pajak dihitung saat pembayaran
                                {qris ? '' : ', di kasir'}.
                            </p>
                        </div>
                    </Screen>
                )}

                {open === 'pay' && (
                    <Screen
                        title="Pembayaran"
                        tableName={table.name}
                        onBack={() => setOpen('cart')}
                        footer={
                            <>
                                {error && <Alert>{error}</Alert>}
                                <button
                                    type="button"
                                    disabled={
                                        busy ||
                                        name.trim() === '' ||
                                        !!memberInvalid
                                    }
                                    onClick={() => void submit()}
                                    className={inkBtn}
                                >
                                    {busy
                                        ? 'Mengirim…'
                                        : payChoice === 'qris'
                                          ? 'Kirim pesanan & bayar QRIS'
                                          : 'Kirim pesanan, bayar di kasir'}
                                </button>
                            </>
                        }
                    >
                        <div className="flex flex-col gap-3.5 px-4 py-5">
                            <div>
                                <p className="text-sm text-[#5B616E]">
                                    Total pesanan · {count} item · a.n.{' '}
                                    {name.trim()}
                                </p>
                                <p className="font-display text-[34px] leading-tight font-semibold tabular-nums">
                                    {rp(total)}
                                </p>
                            </div>
                            <h2 className="font-sans text-lg font-bold">
                                Mau bayar bagaimana?
                            </h2>
                            <div
                                role="radiogroup"
                                aria-label="Cara bayar"
                                className="grid gap-2.5"
                            >
                                <PayOption
                                    on={payChoice === 'qris'}
                                    onPick={() => setPayChoice('qris')}
                                    icon="qr"
                                    title="Bayar sekarang · QRIS"
                                    badge="Lebih cepat"
                                    body="Pakai e-wallet atau m-banking. Pesanan langsung diproses setelah lunas."
                                />
                                <PayOption
                                    on={payChoice === 'kasir'}
                                    onPick={() => setPayChoice('kasir')}
                                    icon="cash"
                                    title="Bayar di kasir"
                                    body="Tunai, kartu, atau QRIS kasir. Bayar kapan saja sebelum pulang."
                                />
                            </div>
                            <p className="text-[13px] leading-relaxed text-[#5B616E]">
                                {payChoice === 'qris'
                                    ? 'Kode QRIS punya batas waktu. Bila gagal, Anda tetap bisa bayar di kasir.'
                                    : autoConfirm
                                      ? `Pesanan tetap dikirim ke dapur. Sebut Meja ${table.name} saat membayar.`
                                      : `Pesanan dikonfirmasi kasir dulu. Sebut Meja ${table.name} saat membayar.`}
                            </p>
                        </div>
                    </Screen>
                )}

                {open === 'status' && (
                    <Screen
                        title={statusTitle}
                        tableName={table.name}
                        tone="muted"
                        onBack={closeStatus}
                        footer={
                            <div className="flex gap-2">
                                {call.enabled && (
                                    <div className="min-w-0 flex-1">
                                        <CallWaiter
                                            token={token}
                                            reasons={call.reasons}
                                            state={status.call ?? null}
                                            onState={(c) =>
                                                setStatus((s) => ({
                                                    ...s,
                                                    call: c,
                                                }))
                                            }
                                        />
                                    </div>
                                )}
                                <button
                                    type="button"
                                    onClick={closeStatus}
                                    className={`flex h-12 items-center justify-center rounded-[14px] bg-[#0F1115] px-4 text-[15px] font-bold text-white ${call.enabled ? 'flex-1' : 'w-full'}`}
                                >
                                    Pesan lagi
                                </button>
                            </div>
                        }
                    >
                        <div className="flex flex-col gap-3 p-4">
                            {done && !showQris && !closed && (
                                <p
                                    role="status"
                                    className="flex gap-2 rounded-xl bg-[#E7F5EC] p-3 text-sm font-medium text-[#146C34]"
                                >
                                    <Ico
                                        name="check"
                                        className="mt-0.5 size-4"
                                    />
                                    {autoConfirm
                                        ? 'Pesanan terkirim dan sedang diproses dapur.'
                                        : 'Pesanan terkirim. Menunggu konfirmasi kasir.'}
                                </p>
                            )}
                            {memberResult?.status === 'joined' && (
                                <p
                                    role="status"
                                    className="rounded-xl bg-[#EEF1FE] p-3 text-sm font-medium text-[#2340D9]"
                                >
                                    Selamat datang, {memberResult.name}! Kamu
                                    sudah jadi member
                                    {member?.points_enabled
                                        ? ' dan poin dikumpulkan setelah pesanan dibayar'
                                        : ''}
                                    .
                                </p>
                            )}
                            {memberResult?.status === 'not_eligible' && (
                                <p className="rounded-xl bg-[#FFF4E5] p-3 text-sm text-[#8A5300]">
                                    {memberResult.message}
                                </p>
                            )}
                            {!memberResult && status.member && (
                                <p className="rounded-xl bg-[#EEF1FE] p-3 text-sm font-medium text-[#2340D9]">
                                    Member: {status.member.name}
                                    {status.member.points !== null
                                        ? ` · ${status.member.points} poin`
                                        : ''}
                                </p>
                            )}
                            {showQris ? (
                                <PayBox
                                    token={token}
                                    amountHint={shown.total}
                                    autoStart={done && payFocus === 'qris'}
                                    onPaid={() => setQrisPaid(true)}
                                    onCashier={
                                        qrisPaid
                                            ? undefined
                                            : () => {
                                                  setPayFocus('kasir');
                                                  setQrisPane(false);
                                              }
                                    }
                                />
                            ) : closed ? (
                                <section
                                    role="status"
                                    className="flex items-center gap-3.5 rounded-[18px] bg-[#E7F5EC] p-4"
                                >
                                    <span className="grid size-12 shrink-0 place-items-center rounded-full bg-[#15803D] text-white">
                                        <Ico name="check" className="size-6" />
                                    </span>
                                    <span>
                                        <span className="block text-[17px] font-bold text-[#146C34]">
                                            Pesanan selesai
                                        </span>
                                        <span className="mt-0.5 block text-sm text-[#146C34]">
                                            Kasir sudah menutup tagihan meja
                                            ini.
                                        </span>
                                    </span>
                                </section>
                            ) : preferQris ? (
                                <section className="rounded-2xl border border-[#E4E6EB] bg-white p-4">
                                    <StatusBadge status="Menunggu Konfirmasi" />
                                    <p className="mt-2 text-sm leading-relaxed text-[#4A505C]">
                                        QRIS dibuat setelah pesanan
                                        dikonfirmasi. Halaman ini berubah
                                        sendiri.
                                    </p>
                                </section>
                            ) : kasirCard ? (
                                <section className="flex flex-col gap-2.5 rounded-[18px] border-2 border-[#0F1115] bg-white p-5">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="text-[15px] font-bold">
                                            Bayar di kasir
                                        </span>
                                        <span className="inline-flex h-6 items-center rounded-md bg-[#FEF3C7] px-2 text-xs font-semibold text-[#8A4B08]">
                                            Belum dibayar
                                        </span>
                                    </div>
                                    <p className="font-display text-4xl leading-none font-semibold tabular-nums">
                                        {rp(shown.total)}
                                    </p>
                                    <div className="rounded-xl bg-[#F5F6F8] px-3.5 py-3">
                                        <p className="text-xs text-[#5B616E]">
                                            Sebut di kasir
                                        </p>
                                        <p className="text-[17px] font-bold">
                                            {guestLabel}
                                        </p>
                                    </div>
                                    <p className="text-sm leading-relaxed text-[#4A505C]">
                                        Bayar tunai, kartu, atau QRIS kasir
                                        kapan saja sebelum pulang.
                                    </p>
                                    {qris && (
                                        <button
                                            type="button"
                                            disabled={!payable}
                                            onClick={() => {
                                                setPayFocus('qris');
                                                if (payable) {
                                                    setQrisPane(true);
                                                }
                                            }}
                                            className={lineBtn}
                                        >
                                            Bayar sekarang pakai QRIS
                                        </button>
                                    )}
                                    {qris && !payable && (
                                        <p className="text-[13px] text-[#5B616E]">
                                            QRIS tersedia setelah kasir
                                            mengonfirmasi.
                                        </p>
                                    )}
                                </section>
                            ) : (
                                !qris && (
                                    <p className="text-center text-sm text-[#5B616E]">
                                        Pembayaran di kasir
                                    </p>
                                )
                            )}
                            {shown.rounds.map((r) => (
                                <OrderCard key={r.id} round={r} kds={kds} />
                            ))}
                            {!showQris && !kasirCard && (
                                <p className="flex items-baseline justify-between px-1 text-[15px] font-semibold">
                                    <span>Total</span>
                                    <span className="font-display text-2xl tabular-nums">
                                        {rp(shown.total)}
                                    </span>
                                </p>
                            )}
                        </div>
                    </Screen>
                )}

                {picking && (
                    <Picker
                        product={picking}
                        onClose={() => setPicking(null)}
                        onAdd={(l) => {
                            add(l);
                            setPicking(null);
                        }}
                    />
                )}

                {review && venue.review_url && (
                    <ReviewAsk
                        url={venue.review_url}
                        outlet={outlet}
                        onClose={() => {
                            setReview(false);
                            try {
                                localStorage.setItem(
                                    'qr.review.at',
                                    String(Date.now()),
                                );
                            } catch {
                                // ignore
                            }
                        }}
                    />
                )}

                {open === 'info' && (
                    <Sheet title="Info kafe" onClose={() => setOpen(null)}>
                        <dl className="grid gap-3 text-sm">
                            {venue.about && (
                                <InfoRow label="Tentang kami">
                                    {venue.about}
                                </InfoRow>
                            )}
                            {venue.hours && (
                                <InfoRow label="Jam buka">
                                    {venue.hours}
                                </InfoRow>
                            )}
                            {venue.address && (
                                <InfoRow label="Alamat">
                                    <span>{venue.address}</span>
                                    <a
                                        className="mt-1 block font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={
                                            mapsHref(outlet, venue) ?? undefined
                                        }
                                    >
                                        Petunjuk arah
                                    </a>
                                </InfoRow>
                            )}
                            {venue.phone && (
                                <InfoRow label="Telepon / WhatsApp">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        href={`tel:${venue.phone.replace(/[^\d+]/g, '')}`}
                                    >
                                        {venue.phone}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.instagram && (
                                <InfoRow label="Instagram">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={`https://instagram.com/${venue.instagram.replace(/^@/, '')}`}
                                    >
                                        {venue.instagram.startsWith('@')
                                            ? venue.instagram
                                            : `@${venue.instagram}`}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.whatsapp && (
                                <InfoRow label="WhatsApp">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={waLink(venue.whatsapp)}
                                    >
                                        Chat {venue.whatsapp}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.tiktok && (
                                <InfoRow label="TikTok">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={`https://www.tiktok.com/@${venue.tiktok.replace(/^@/, '')}`}
                                    >
                                        @{venue.tiktok.replace(/^@/, '')}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.facebook && (
                                <InfoRow label="Facebook">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={
                                            /^https?:\/\//i.test(venue.facebook)
                                                ? venue.facebook
                                                : `https://facebook.com/${venue.facebook.replace(/^@/, '')}`
                                        }
                                    >
                                        {venue.facebook}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.website && (
                                <InfoRow label="Website">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={venue.website}
                                    >
                                        {venue.website.replace(
                                            /^https?:\/\//i,
                                            '',
                                        )}
                                    </a>
                                </InfoRow>
                            )}
                            {venue.review_url && (
                                <InfoRow label="Ulasan">
                                    <a
                                        className="font-semibold text-[#2340D9]"
                                        target="_blank"
                                        rel="noreferrer"
                                        href={venue.review_url}
                                    >
                                        Tulis review di Google
                                    </a>
                                </InfoRow>
                            )}
                            {venue.wifi_name && (
                                <InfoRow label="WiFi">
                                    <span className="block font-semibold">
                                        {venue.wifi_name}
                                    </span>
                                    {venue.wifi_username && (
                                        <>
                                            <span className="mt-1 block text-xs text-[#5B616E]">
                                                Username
                                            </span>
                                            <CopyField
                                                value={venue.wifi_username}
                                            />
                                        </>
                                    )}
                                    {venue.wifi_password && (
                                        <>
                                            {venue.wifi_username && (
                                                <span className="mt-1 block text-xs text-[#5B616E]">
                                                    Password
                                                </span>
                                            )}
                                            <CopyField
                                                value={venue.wifi_password}
                                            />
                                        </>
                                    )}
                                </InfoRow>
                            )}
                        </dl>
                    </Sheet>
                )}
            </div>
        </>
    );
}

function TableChip({
    name,
    className = '',
}: {
    name: string;
    className?: string;
}) {
    return (
        <span
            className={`inline-flex h-[30px] items-center rounded-full bg-[#EEF1FF] px-3 text-[13px] font-bold text-[#2340D9] ${className}`}
        >
            Meja {name}
        </span>
    );
}

function Alert({ children }: { children: ReactNode }) {
    return (
        <p
            role="alert"
            className="mb-2 rounded-xl bg-[#FDECEA] px-3 py-2 text-sm text-[#B42318]"
        >
            {children}
        </p>
    );
}

function Welcome({
    outlet,
    venue,
    tableName,
    qris,
    hasInfo,
    onEnter,
    onInfo,
    call,
}: {
    outlet: string | null;
    venue: Venue;
    tableName: string;
    qris: boolean;
    hasInfo: boolean;
    onEnter: () => void;
    onInfo: () => void;
    call: ReactNode;
}) {
    const maps = mapsHref(outlet, venue);
    const links = [
        venue.whatsapp
            ? { href: waLink(venue.whatsapp), label: 'WhatsApp' }
            : null,
        venue.instagram
            ? {
                  href: `https://instagram.com/${venue.instagram.replace(/^@/, '')}`,
                  label: 'Instagram',
              }
            : null,
        maps ? { href: maps, label: 'Peta' } : null,
    ].filter((x): x is { href: string; label: string } => x !== null);
    const steps = [
        'Pilih menu, lalu kirim pesanan dari HP ini.',
        qris
            ? 'Bayar sekarang lewat QRIS, atau nanti di kasir.'
            : 'Pembayaran dilakukan di kasir.',
        'Pantau status di sini. Waiter mengantar ke meja.',
    ];
    const hours = (venue.hours ?? '').trim();

    return (
        <div className="flex min-h-dvh flex-col bg-white">
            <div className="relative h-[240px] shrink-0 bg-[#E8EAEE] sm:h-[280px]">
                {venue.banner ? (
                    <img
                        src={venue.banner}
                        alt=""
                        className="size-full object-cover"
                    />
                ) : (
                    <div className="grid size-full place-items-center text-sm font-semibold text-[#4A505C]">
                        Foto kafe
                    </div>
                )}
                {hours !== '' && (
                    <span className="absolute top-3.5 left-4 inline-flex max-w-[calc(100%-2rem)] items-center gap-1.5 truncate rounded-full bg-white py-1.5 pr-3 pl-2.5 text-[12px] font-bold text-[#146C34] shadow-[0_2px_8px_rgba(15,17,21,0.12)]">
                        <span className="size-1.5 shrink-0 rounded-full bg-[#15803D]" />
                        <span className="truncate">{hours}</span>
                    </span>
                )}
            </div>

            <div className="relative z-10 -mt-7 flex min-h-0 flex-1 flex-col px-5">
                <div className="flex items-end gap-3">
                    {venue.logo ? (
                        <img
                            src={venue.logo}
                            alt=""
                            className="size-[56px] shrink-0 rounded-[14px] border-[3px] border-white bg-white object-cover shadow-[0_2px_8px_rgba(15,17,21,0.12)] sm:size-[60px] sm:rounded-2xl"
                        />
                    ) : (
                        <span className="grid size-[56px] shrink-0 place-items-center rounded-[14px] border-[3px] border-white bg-[#0F1115] font-display text-2xl font-bold text-white shadow-[0_2px_8px_rgba(15,17,21,0.12)] sm:size-[60px] sm:rounded-2xl sm:text-[26px]">
                            {monogram(outlet)}
                        </span>
                    )}
                    {/* pt keeps name on the white page — not over the banner photo */}
                    <div className="min-w-0 flex-1 pt-7 pb-0.5">
                        <p className="truncate text-[17px] leading-tight font-bold sm:text-lg">
                            {outlet ?? 'Outlet'}
                        </p>
                        {venue.address && (
                            <p className="mt-0.5 line-clamp-1 text-[13px] leading-snug text-[#5B616E]">
                                {venue.address}
                            </p>
                        )}
                    </div>
                </div>

                <div className="mt-3.5 flex flex-col gap-3.5 pb-2">
                    <section className="flex items-center justify-between gap-3 rounded-[16px] bg-[#0F1115] px-4 py-3.5 text-white">
                        <span className="flex min-w-0 flex-col gap-0.5">
                            <span className="text-[12px] text-[#C9CED6]">
                                Anda duduk di
                            </span>
                            <span className="font-display text-[30px] leading-none font-semibold tracking-tight">
                                Meja {tableName}
                            </span>
                        </span>
                        <span className="max-w-[6.75rem] shrink-0 text-right text-[12px] leading-snug text-[#C9CED6]">
                            Kode meja terverifikasi
                        </span>
                    </section>

                    <div className="flex flex-col gap-2.5">
                        <p className="text-[15px] font-bold">Cara pesan</p>
                        {steps.map((text, i) => (
                            <div
                                key={text}
                                className="flex items-start gap-3 text-[13px] leading-[1.45] text-[#2A2E36] sm:text-sm"
                            >
                                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#F0F1F3] text-[12px] font-bold">
                                    {i + 1}
                                </span>
                                <span>{text}</span>
                            </div>
                        ))}
                    </div>

                    {(links.length > 0 || hasInfo) && (
                        <div className="flex gap-2">
                            {links.map((l) => (
                                <a
                                    key={l.label}
                                    href={l.href}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="flex h-11 min-w-0 flex-1 items-center justify-center rounded-xl border border-[#E4E6EB] bg-white text-[12px] font-semibold text-[#2A2E36] sm:text-[13px]"
                                >
                                    {l.label}
                                </a>
                            ))}
                            {hasInfo && (
                                <button
                                    type="button"
                                    onClick={onInfo}
                                    className="flex h-11 min-w-0 flex-1 items-center justify-center gap-1 rounded-xl border border-[#E4E6EB] bg-white text-[12px] font-semibold text-[#2A2E36] sm:text-[13px]"
                                >
                                    <Ico name="info" className="size-3.5" />
                                    Info
                                </button>
                            )}
                        </div>
                    )}
                </div>
            </div>

            <div className="mt-auto flex shrink-0 flex-col gap-2 border-t border-[#F0F1F3] bg-white px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <button type="button" onClick={onEnter} className={inkBtn}>
                    Lihat menu
                </button>
                {call}
            </div>
        </div>
    );
}

function Screen({
    title,
    tableName,
    onBack,
    children,
    footer,
    tone = 'white',
}: {
    title: string;
    tableName: string;
    onBack: () => void;
    children: ReactNode;
    footer?: ReactNode;
    tone?: 'white' | 'muted';
}) {
    useEffect(() => {
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = prev;
        };
    }, []);

    const bg = tone === 'muted' ? 'bg-[#F5F6F8]' : 'bg-white';

    return (
        <div className={`fixed inset-0 z-30 flex justify-center ${bg}`}>
            <div
                className={`flex h-full w-full max-w-lg flex-col ${bg} text-[#0F1115]`}
            >
                <header className="flex h-14 shrink-0 items-center gap-1 border-b border-[#E4E6EB] bg-white pr-4 pl-1">
                    <button
                        type="button"
                        onClick={onBack}
                        aria-label="Kembali"
                        className="grid size-11 place-items-center"
                    >
                        <Ico name="back" className="size-[22px]" />
                    </button>
                    <span className="text-[17px] font-bold">{title}</span>
                    <TableChip name={tableName} className="ml-auto" />
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {children}
                </div>
                {footer && (
                    <div className="shrink-0 border-t border-[#E4E6EB] bg-white px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}

function ItemControl({
    name,
    out,
    hasOptions,
    inCart,
    onPick,
    onBump,
}: {
    name: string;
    out: boolean;
    hasOptions: boolean;
    inCart: number;
    onPick: () => void;
    onBump: (delta: 1 | -1) => void;
}) {
    if (out) {
        return (
            <span className="inline-flex h-[26px] shrink-0 items-center rounded-md bg-[#FDECEA] px-2 text-xs font-bold text-[#B42318]">
                HABIS
            </span>
        );
    }

    if (hasOptions) {
        return (
            <button
                type="button"
                onClick={onPick}
                aria-label={`Pilih ${name}`}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-[10px] bg-[#0F1115] px-3 text-sm font-semibold text-white"
            >
                {inCart > 0 ? `Pilih · ${inCart}` : 'Pilih'}
            </button>
        );
    }

    if (inCart === 0) {
        return (
            <button
                type="button"
                onClick={() => onBump(1)}
                aria-label={`Tambah ${name}`}
                className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-[#D5D9E0] bg-white text-lg text-[#0F1115]"
            >
                +
            </button>
        );
    }

    return (
        <Stepper
            qty={inCart}
            onDec={() => onBump(-1)}
            onInc={() => onBump(1)}
            decLabel={`Kurangi ${name}`}
            incLabel={`Tambah ${name}`}
        />
    );
}

function Stepper({
    qty,
    onDec,
    onInc,
    decLabel = 'Kurangi',
    incLabel = 'Tambah',
}: {
    qty: number;
    onDec: () => void;
    onInc: () => void;
    decLabel?: string;
    incLabel?: string;
}) {
    const key =
        'grid size-11 place-items-center rounded-[10px] border border-[#E4E6EB] bg-white text-lg text-[#0F1115]';

    return (
        <div className="flex shrink-0 items-center">
            <button
                type="button"
                aria-label={decLabel}
                onClick={onDec}
                className={key}
            >
                −
            </button>
            <span
                className="w-6 text-center text-sm font-bold tabular-nums"
                aria-live="polite"
            >
                {qty}
            </span>
            <button
                type="button"
                aria-label={incLabel}
                onClick={onInc}
                className={key}
            >
                +
            </button>
        </div>
    );
}

function PayOption({
    on,
    onPick,
    icon,
    title,
    body,
    badge,
}: {
    on: boolean;
    onPick: () => void;
    icon: 'qr' | 'cash';
    title: string;
    body: string;
    badge?: string;
}) {
    return (
        <button
            type="button"
            role="radio"
            aria-checked={on}
            onClick={onPick}
            className={`flex w-full items-start gap-3.5 rounded-2xl border-2 bg-white p-4 text-left ${on ? 'border-[#0F1115]' : 'border-[#E4E6EB]'}`}
        >
            <span
                className={`mt-0.5 size-[22px] shrink-0 rounded-full ${on ? 'border-[7px] border-[#0F1115]' : 'border-2 border-[#A9B0BD]'}`}
            />
            <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold">
                    {title}
                    {badge && (
                        <span className="inline-flex h-[22px] items-center rounded-md bg-[#E7F5EC] px-1.5 text-[11px] font-bold text-[#146C34]">
                            {badge}
                        </span>
                    )}
                </span>
                <span className="mt-1 block text-sm leading-snug text-[#4A505C]">
                    {body}
                </span>
            </span>
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#F5F6F8]">
                <Ico name={icon} className="size-[22px]" />
            </span>
        </button>
    );
}

function OrderCard({ round, kds }: { round: StatusRound; kds: boolean }) {
    return (
        <section className="flex flex-col gap-3 rounded-2xl border border-[#E4E6EB] bg-white p-4">
            <div className="flex items-center justify-between gap-2">
                <h3 className="font-sans text-[15px] font-bold">
                    Status pesanan
                </h3>
                <StatusBadge status={round.status} />
            </div>
            {round.status !== 'Ditolak' && (
                <Progress label={round.status} kds={kds} />
            )}
            {round.reject_reason && (
                <p className="text-sm text-[#B42318]">
                    Alasan: {round.reject_reason}
                </p>
            )}
            <ul className="grid gap-1.5 text-sm text-[#4A505C]">
                {round.items.map((i, k) => (
                    <li
                        key={k}
                        className={`flex gap-2 ${i.voided ? 'line-through opacity-60' : ''}`}
                    >
                        <span className="font-semibold text-[#0F1115] tabular-nums">
                            {i.qty}×
                        </span>
                        <span className="min-w-0 flex-1">
                            {i.name}
                            {i.modifiers.length
                                ? ` (${i.modifiers.join(', ')})`
                                : ''}
                            {i.note && (
                                <span className="mt-0.5 block text-[13px] text-[#5B616E]">
                                    Catatan: {i.note}
                                </span>
                            )}
                        </span>
                    </li>
                ))}
            </ul>
            <p className="text-xs text-[#5B616E]">
                {new Date(round.created_at).toLocaleTimeString('id-ID', {
                    hour: '2-digit',
                    minute: '2-digit',
                })}
            </p>
        </section>
    );
}

function StatusBadge({ status }: { status: string }) {
    const look =
        status === 'Ditolak'
            ? 'bg-[#FDECEA] text-[#B42318]'
            : status === 'Siap'
              ? 'bg-[#E7F5EC] text-[#146C34]'
              : status === 'Menunggu Konfirmasi'
                ? 'bg-[#F0F1F3] text-[#4A505C]'
                : 'bg-[#FEF3C7] text-[#8A4B08]';
    const text =
        status === 'Menunggu Konfirmasi'
            ? 'Menunggu kasir'
            : status === 'Dibuat'
              ? 'Sedang dibuat'
              : status === 'Siap'
                ? 'Siap diantar'
                : status;

    return (
        <span
            className={`inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs font-semibold ${look}`}
        >
            {text}
        </span>
    );
}

function ReviewAsk({
    url,
    outlet,
    onClose,
}: {
    url: string;
    outlet: string | null;
    onClose: () => void;
}) {
    return (
        <div
            className="qr-fade fixed inset-0 z-50 grid place-items-end justify-center bg-[#0F1115]/50 p-4 sm:place-items-center"
            role="dialog"
            aria-modal="true"
            aria-label="Review Google"
            onClick={onClose}
        >
            <div
                className="qr-rise w-full max-w-lg rounded-2xl bg-[#0F1115] p-5 text-white shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <h2 className="font-sans text-base font-bold">
                    Suka dengan pesanannya?
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-[#C9CED6]">
                    Ulasan di Google membantu {outlet ?? 'kami'}. Hanya
                    sebentar.
                </p>
                <div className="mt-4 flex gap-2">
                    <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        onClick={onClose}
                        className="flex h-12 flex-1 items-center justify-center rounded-xl bg-white text-[15px] font-bold text-[#0F1115]"
                    >
                        Tulis ulasan
                    </a>
                    <button
                        type="button"
                        onClick={onClose}
                        className="h-12 rounded-xl border border-[#3A3F4A] px-4 text-sm font-semibold text-[#E3E6EB]"
                    >
                        Nanti
                    </button>
                </div>
            </div>
        </div>
    );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="rounded-2xl bg-[#F5F6F8] p-3.5">
            <dt className="mb-1 text-xs font-semibold text-[#5B616E]">
                {label}
            </dt>
            <dd className="text-[15px] leading-snug break-words">{children}</dd>
        </div>
    );
}

/** A value the guest wants to copy (the WiFi password), with a tap-to-copy button. */
function CopyField({ value }: { value: string }) {
    const [copied, setCopied] = useState(false);

    return (
        <span className="mt-1.5 flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-white px-2.5 py-1.5 text-sm break-all">
                {value}
            </code>
            <button
                type="button"
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(value);
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2000);
                    } catch {
                        // clipboard blocked: the password stays visible to type
                    }
                }}
                className="h-11 shrink-0 rounded-[10px] bg-[#0F1115] px-3.5 text-xs font-semibold text-white"
            >
                {copied ? 'Tersalin' : 'Salin'}
            </button>
        </span>
    );
}

/** Where an order stands: confirmed by the cashier, being made, ready. */
function Progress({ label, kds }: { label: string; kds: boolean }) {
    const names = kds
        ? ['Diterima', 'Dibuat', 'Siap diantar']
        : ['Dikirim', 'Diterima'];
    const index = (() => {
        if (label === 'Menunggu Konfirmasi' || label === 'Ditolak') {
            return -1;
        }

        if (!kds) {
            return names.length - 1;
        }

        if (label === 'Siap') {
            return 2;
        }

        if (label === 'Dibuat') {
            return 1;
        }

        return 0;
    })();

    return (
        <div aria-hidden>
            <div
                className={`grid gap-1.5 ${kds ? 'grid-cols-3' : 'grid-cols-2'}`}
            >
                {names.map((n, i) => {
                    const finished =
                        label === 'Siap' || (!kds && index >= 0 && i === index);
                    const done = i < index || (i === index && finished);
                    const current = i === index && !finished;
                    const waiting = index < 0 && i === 0;
                    const bar = done
                        ? 'bg-[#15803D]'
                        : current
                          ? 'bg-[#D9A400]'
                          : waiting
                            ? 'bg-[#8A93A5]'
                            : 'bg-[#D5D9E0]';

                    return (
                        <span key={n}>
                            <span className={`block h-1 rounded-full ${bar}`} />
                            <span
                                className={`mt-1 block text-[12px] ${i <= index ? 'font-semibold text-[#0F1115]' : 'text-[#5B616E]'}`}
                            >
                                {n}
                            </span>
                        </span>
                    );
                })}
            </div>
        </div>
    );
}

type Pay = {
    public_id: string;
    status: string;
    amount: number;
    expires_at: string | null;
    qr: string | null;
    simulated: boolean;
    can_simulate?: boolean;
    receipt_url?: string | null;
};

type PayResult = { ok: true; pay: Pay } | { ok: false; message: string };

const payJobs = new Map<string, Promise<PayResult>>();

async function postPay(token: string): Promise<PayResult> {
    try {
        const res = await fetch(`/m/${token}/pay`, {
            method: 'POST',
            headers: {
                Accept: 'application/json',
                'X-XSRF-TOKEN': xsrf(),
            },
        });
        const data = (await res.json()) as Pay & { message?: string };

        if (!res.ok) {
            return {
                ok: false,
                message:
                    data.message ?? 'QRIS belum bisa dibuat. Bayar di kasir.',
            };
        }

        return { ok: true, pay: data };
    } catch {
        return { ok: false, message: 'Koneksi terputus. Coba lagi.' };
    }
}

/** Saves the QRIS code as a PNG, so the guest can open it from their banking app's gallery picker. */
function saveQr(src: string, name: string) {
    const img = new Image();

    img.onload = () => {
        const size = 720;
        const pad = 40;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
            return;
        }

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2);
        canvas.toBlob((blob) => {
            if (!blob) {
                return;
            }

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${name}.png`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        }, 'image/png');
    };
    img.src = src;
}

function useLeft(iso: string | null, on: boolean): string | null {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!on || !iso) {
            return;
        }

        const id = window.setInterval(() => setNow(Date.now()), 1000);

        return () => window.clearInterval(id);
    }, [iso, on]);

    if (!on || !iso) {
        return null;
    }

    const sec = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
    const m = Math.floor(sec / 60);
    const s = sec % 60;

    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** Pay the table's bill with a dynamic QRIS code; polls until the gateway reports it paid. */
function PayBox({
    token,
    amountHint,
    autoStart,
    onCashier,
    onPaid,
}: {
    token: string;
    amountHint: number;
    autoStart: boolean;
    onCashier?: () => void;
    onPaid?: () => void;
}) {
    const [pay, setPay] = useState<Pay | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const onPaidRef = useRef(onPaid);
    onPaidRef.current = onPaid;
    const left = useLeft(
        pay?.expires_at ?? null,
        pay?.status === 'pending' && !!pay.qr,
    );

    const apply = (result: PayResult) => {
        if (result.ok) {
            setPay(result.pay);
            setError('');
        } else {
            setError(result.message);
        }
    };

    const start = async () => {
        setBusy(true);
        setError('');
        apply(await postPay(token));
        setBusy(false);
    };

    useEffect(() => {
        if (!autoStart || pay) {
            return;
        }

        let live = true;
        setBusy(true);
        setError('');
        let job = payJobs.get(token);

        if (!job) {
            job = postPay(token);
            payJobs.set(token, job);
            void job.finally(() => {
                window.setTimeout(() => payJobs.delete(token), 1500);
            });
        }

        void job.then((result) => {
            if (!live) {
                return;
            }

            apply(result);
            setBusy(false);
        });

        return () => {
            live = false;
        };
    }, [autoStart, pay, token]);

    useEffect(() => {
        if (pay?.status === 'paid') {
            onPaidRef.current?.();
        }
    }, [pay?.status]);

    const simulate = async (publicId: string) => {
        setBusy(true);

        try {
            const res = await fetch(`/m/${token}/pay/${publicId}/simulate`, {
                method: 'POST',
                headers: {
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': xsrf(),
                },
            });

            if (res.ok) {
                setPay(await res.json());
            }
        } finally {
            setBusy(false);
        }
    };

    useEffect(() => {
        if (!pay || pay.status !== 'pending') {
            return;
        }

        const id = window.setInterval(async () => {
            try {
                const res = await fetch(`/m/${token}/pay/${pay.public_id}`, {
                    headers: { Accept: 'application/json' },
                });

                if (res.ok) {
                    setPay(await res.json());
                }
            } catch {
                // keep waiting
            }
        }, 3000);

        return () => window.clearInterval(id);
    }, [pay, token]);

    const amount = pay?.amount ?? amountHint;

    if (pay?.status === 'paid') {
        return (
            <div
                role="status"
                className="flex flex-col items-center gap-2 py-2 text-center"
            >
                <span className="grid size-16 place-items-center rounded-full bg-[#15803D] text-white">
                    <Ico name="check" className="size-8" />
                </span>
                <p className="font-display text-2xl font-semibold">
                    Pembayaran berhasil
                </p>
                <p className="text-[15px] text-[#4A505C] tabular-nums">
                    {rp(pay.amount)} · QRIS
                </p>
                {pay.receipt_url && (
                    <a
                        href={pay.receipt_url}
                        download
                        className="mt-2 flex h-12 w-full items-center justify-center rounded-xl border border-[#D5D8DE] text-[15px] font-bold"
                    >
                        Unduh struk
                    </a>
                )}
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center gap-3.5">
            <div className="flex flex-col items-center gap-0.5">
                <span className="text-sm text-[#5B616E]">Total dibayar</span>
                <span className="font-display text-4xl font-semibold tabular-nums">
                    {rp(amount)}
                </span>
            </div>
            {pay?.status === 'pending' && pay.qr ? (
                <div className="flex w-full flex-col items-center gap-3 rounded-[20px] border border-[#E4E6EB] bg-white p-[18px]">
                    <img
                        src={pay.qr}
                        alt={`Kode QRIS untuk ${rp(pay.amount)}`}
                        className="size-[216px] bg-white"
                    />
                    <p
                        role="status"
                        className={`inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] font-semibold ${left === '00:00' ? 'bg-[#FDECEA] text-[#B42318]' : 'bg-[#FEF3C7] text-[#8A4B08]'}`}
                    >
                        <span
                            className={`size-2 rounded-full ${left === '00:00' ? 'bg-[#B42318]' : 'bg-[#D9A400]'}`}
                        />
                        {left === '00:00'
                            ? 'Waktu habis'
                            : `Menunggu pembayaran${left ? ` · ${left}` : ''}`}
                    </p>
                </div>
            ) : (
                <div className="grid w-full gap-2">
                    {pay && pay.status !== 'pending' && (
                        <p
                            role="alert"
                            className="text-center text-sm text-[#B42318]"
                        >
                            Kode QR sudah tidak berlaku. Buat yang baru.
                        </p>
                    )}
                    {error && (
                        <p
                            role="alert"
                            className="text-center text-sm text-[#B42318]"
                        >
                            {error}
                        </p>
                    )}
                    <button
                        type="button"
                        disabled={busy}
                        onClick={() => void start()}
                        className={inkBtn}
                    >
                        {busy ? 'Membuat QR…' : 'Bayar dengan QRIS'}
                    </button>
                </div>
            )}
            <ol className="list-decimal space-y-1 self-stretch pl-5 text-sm leading-relaxed text-[#4A505C]">
                <li>Buka aplikasi bank atau e-wallet, lalu scan.</li>
                <li>Pakai HP ini? Unduh kodenya, lalu unggah di aplikasi.</li>
                <li>Halaman berubah sendiri setelah lunas.</li>
            </ol>
            {pay?.qr && (
                <button
                    type="button"
                    onClick={() => saveQr(pay.qr!, `qris-${pay.amount}`)}
                    className={lineBtn}
                >
                    Unduh QR
                </button>
            )}
            {pay?.simulated && (
                <p className="text-center text-xs text-[#8A4B08]">
                    Mode simulasi: tidak ada uang yang bergerak.
                </p>
            )}
            {pay?.can_simulate && (
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => void simulate(pay.public_id)}
                    className="h-11 rounded-xl border border-[#8A4B08]/40 px-4 text-sm font-semibold text-[#8A4B08]"
                >
                    Simulasikan bayar
                </button>
            )}
            {onCashier && (
                <button
                    type="button"
                    onClick={onCashier}
                    className="flex h-11 items-center justify-center text-sm font-semibold text-[#2340D9]"
                >
                    Ganti: bayar di kasir saja
                </button>
            )}
        </div>
    );
}

/** "Panggil waiter": the guest picks why, staff hear a bell at their screen, and the guest sees when it is handled. */
function CallWaiter({
    token,
    reasons,
    state,
    onState,
}: {
    token: string;
    reasons: Record<string, string>;
    state: CallState;
    onState: (c: CallState) => void;
}) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const waiting = state?.status === 'pending';
    const [flash, setFlash] = useState(false);
    const was = useRef<string | undefined>(state?.status);

    // "Sudah ditangani" is a short thank-you, then the button is ready for the next call.
    useEffect(() => {
        if (was.current === 'pending' && state?.status === 'handled') {
            setFlash(true);
            const id = window.setTimeout(() => setFlash(false), 6000);

            return () => window.clearTimeout(id);
        }

        was.current = state?.status;
    }, [state?.status]);
    const handled = flash && state?.status === 'handled';

    const send = async (reason: string) => {
        setBusy(true);
        setError(null);

        try {
            const res = await fetch(`/m/${token}/call`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    'X-XSRF-TOKEN': xsrf(),
                },
                body: JSON.stringify({ reason }),
            });

            if (res.status === 429) {
                setError('Terlalu sering. Tunggu sebentar ya.');

                return;
            }

            if (!res.ok) {
                setError('Belum bisa memanggil. Coba lagi.');

                return;
            }

            onState((await res.json()).call);
            setOpen(false);
        } catch {
            setError('Koneksi bermasalah. Coba lagi.');
        } finally {
            setBusy(false);
        }
    };

    const look = waiting
        ? 'border-[#8A4B08]/30 bg-[#FEF3C7] text-[#8A4B08]'
        : handled
          ? 'border-[#146C34]/30 bg-[#E7F5EC] text-[#146C34]'
          : 'border-[#D5D9E0] bg-white text-[#0F1115]';

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-[14px] border text-[15px] font-semibold ${look}`}
            >
                <Ico
                    name={handled ? 'check' : 'bell'}
                    className={`size-4 ${waiting ? 'animate-pulse' : ''}`}
                />
                {waiting
                    ? 'Menunggu waiter…'
                    : handled
                      ? 'Sudah ditangani'
                      : 'Panggil waiter'}
            </button>
            {open &&
                createPortal(
                    <Sheet
                        title="Panggil waiter"
                        onClose={() => setOpen(false)}
                    >
                        {waiting && (
                            <p className="mb-3 rounded-xl bg-[#FEF3C7] p-3 text-sm text-[#8A4B08]">
                                Waiter sudah dipanggil ({state?.reason}). Tekan
                                lagi kalau belum datang.
                            </p>
                        )}
                        <p className="mb-3 text-sm text-[#5B616E]">
                            Pilih keperluan, staf akan datang ke meja kamu.
                        </p>
                        <div className="grid gap-2">
                            {Object.entries(reasons).map(([key, label]) => (
                                <button
                                    key={key}
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void send(key)}
                                    className="flex h-14 items-center rounded-[14px] border border-[#E4E6EB] bg-white px-4 text-left text-base font-semibold disabled:opacity-50"
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        {error && (
                            <p
                                role="alert"
                                className="mt-3 text-sm text-[#B42318]"
                            >
                                {error}
                            </p>
                        )}
                    </Sheet>,
                    document.body,
                )}
        </>
    );
}

function Sheet({
    title,
    subtitle,
    onClose,
    children,
    footer,
    displayTitle = false,
}: {
    title: string;
    subtitle?: ReactNode;
    onClose: () => void;
    children: ReactNode;
    footer?: ReactNode;
    displayTitle?: boolean;
}) {
    useEffect(() => {
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = prev;
        };
    }, []);

    return (
        <div
            className="qr-fade fixed inset-0 z-40 flex items-end justify-center bg-[#0F1115]/50"
            role="dialog"
            aria-modal="true"
            aria-label={title}
            onClick={onClose}
        >
            <div
                className="qr-rise flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-2xl bg-white text-[#0F1115] shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex justify-center pt-2.5">
                    <span
                        aria-hidden
                        className="h-[5px] w-10 rounded-full bg-[#D5D9E0]"
                    />
                </div>
                <div className="flex items-start gap-2 border-b border-[#E4E6EB] py-2 pr-2 pl-5">
                    <div className="min-w-0 flex-1 py-1">
                        <h2
                            className={`text-[22px] leading-tight font-semibold ${displayTitle ? 'font-display' : 'font-sans text-xl'}`}
                        >
                            {title}
                        </h2>
                        {subtitle && (
                            <div className="mt-1 text-sm text-[#4A505C] tabular-nums">
                                {subtitle}
                            </div>
                        )}
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Tutup"
                        className="grid size-11 place-items-center text-[#2A2E36]"
                    >
                        <Ico name="close" className="size-[22px]" />
                    </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    {children}
                </div>
                {footer && (
                    <div className="border-t border-[#E4E6EB] bg-white px-5 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                        {footer}
                    </div>
                )}
            </div>
        </div>
    );
}

function OptButton({
    on,
    kind,
    disabled,
    onClick,
    label,
    price,
}: {
    on: boolean;
    kind: 'radio' | 'check';
    disabled?: boolean;
    onClick: () => void;
    label: string;
    price?: string;
}) {
    return (
        <button
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={onClick}
            className={`flex min-h-[52px] w-full items-center gap-2.5 rounded-xl border px-3.5 py-2 text-left text-[15px] disabled:opacity-45 ${on ? 'border-[#3355FF] bg-[#EEF1FF] font-semibold text-[#2340D9]' : 'border-[#E4E6EB] bg-white text-[#0F1115]'}`}
        >
            {kind === 'radio' ? (
                <span
                    className={`size-[18px] shrink-0 rounded-full ${on ? 'border-[6px] border-[#3355FF]' : 'border-2 border-[#A9B0BD]'}`}
                />
            ) : (
                <span
                    className={`grid size-[18px] shrink-0 place-items-center rounded-[5px] border-2 text-white ${on ? 'border-[#3355FF] bg-[#3355FF]' : 'border-[#A9B0BD]'}`}
                >
                    {on && <Ico name="check" className="size-3" />}
                </span>
            )}
            <span className="min-w-0 flex-1">{label}</span>
            {price && (
                <span
                    className={`shrink-0 text-sm tabular-nums ${on ? '' : 'text-[#4A505C]'}`}
                >
                    {price}
                </span>
            )}
        </button>
    );
}

function Picker({
    product,
    onClose,
    onAdd,
}: {
    product: Product;
    onClose: () => void;
    onAdd: (l: Line) => void;
}) {
    const [variantId, setVariantId] = useState<number | null>(
        (product.variants.find((v) => v.is_available) ?? product.variants[0])
            ?.id ?? null,
    );
    const [picked, setPicked] = useState<Record<number, number[]>>(() =>
        initialModifierPicks(product.modifier_groups),
    );
    const [picks, setPicks] = useState<BundlePicks>(() =>
        initialPicks(product),
    );
    const isBundle = bundleParts(product).length > 0;
    const [qty, setQty] = useState(1);
    const [note, setNote] = useState('');

    const unit =
        bundleExtra(product, picks) +
        (product.variants.find((v) => v.id === variantId)?.price ??
            product.price) +
        product.modifier_groups
            .flatMap((g) =>
                g.modifiers.filter((m: Modifier) =>
                    picked[g.id]?.includes(m.id),
                ),
            )
            .reduce((s, m) => s + m.price_delta, 0);
    const missing = product.modifier_groups.find(
        (g) => (picked[g.id]?.length ?? 0) < g.min,
    );
    const bundleMissing = bundleProblem(product, picks);

    const toggle = (gid: number, id: number, max: number) =>
        setPicked((p) => {
            const cur = p[gid] ?? [];

            return cur.includes(id)
                ? { ...p, [gid]: cur.filter((x) => x !== id) }
                : {
                      ...p,
                      [gid]:
                          max === 1
                              ? [id]
                              : cur.length < max
                                ? [...cur, id]
                                : cur,
                  };
        });

    return (
        <Sheet
            title={product.name}
            displayTitle
            subtitle={rp(unit)}
            onClose={onClose}
            footer={
                <>
                    {(missing || bundleMissing) && (
                        <p className="mb-2 text-xs font-medium text-[#B42318]">
                            {missing
                                ? `Pilih minimal ${missing.min} untuk ${missing.name}`
                                : bundleMissing}
                        </p>
                    )}
                    <div className="flex items-center gap-2.5">
                        <button
                            type="button"
                            aria-label="Kurangi"
                            className="grid size-11 place-items-center rounded-[10px] border border-[#E4E6EB] bg-white text-lg"
                            onClick={() => setQty((q) => Math.max(1, q - 1))}
                        >
                            −
                        </button>
                        <span className="w-6 text-center text-lg font-bold tabular-nums">
                            {qty}
                        </span>
                        <button
                            type="button"
                            aria-label="Tambah"
                            className="grid size-11 place-items-center rounded-[10px] border border-[#E4E6EB] bg-white text-lg"
                            onClick={() => setQty((q) => Math.min(20, q + 1))}
                        >
                            +
                        </button>
                        <button
                            type="button"
                            disabled={!!missing || !!bundleMissing}
                            onClick={() => {
                                const ids = Object.values(picked).flat();
                                const names = product.modifier_groups.flatMap(
                                    (g) =>
                                        g.modifiers
                                            .filter((m) => ids.includes(m.id))
                                            .map((m) => m.name),
                                );
                                const v = product.variants.find(
                                    (x) => x.id === variantId,
                                );
                                onAdd({
                                    key: uuid(),
                                    product,
                                    variantId,
                                    modifierIds: ids,
                                    parts: isBundle
                                        ? bundlePayload(product, picks)
                                        : undefined,
                                    qty,
                                    note: note.trim(),
                                    unit,
                                    label: [
                                        product.name,
                                        v ? `(${v.name})` : '',
                                        names.length
                                            ? `· ${names.join(', ')}`
                                            : '',
                                        isBundle && bundleNeedsChoice(product)
                                            ? `· ${bundleLabel(product, picks)}`
                                            : '',
                                    ]
                                        .filter(Boolean)
                                        .join(' '),
                                });
                            }}
                            className="h-14 min-w-0 flex-1 rounded-[14px] bg-[#0F1115] px-3 text-[15px] font-bold text-white disabled:opacity-50"
                        >
                            Tambah · {rp(unit * qty)}
                        </button>
                    </div>
                </>
            }
        >
            <div className="flex flex-col gap-5">
                {product.image && (
                    <img
                        src={product.image}
                        alt=""
                        className="aspect-video w-full rounded-[14px] object-cover"
                    />
                )}
                {product.description && (
                    <p className="-mt-2 text-sm leading-snug text-[#5B616E]">
                        {product.description}
                    </p>
                )}
                {product.variants.length > 0 && (
                    <fieldset className="grid gap-2 border-0 p-0">
                        <legend className="mb-2 flex items-center gap-2 text-[15px] font-bold">
                            Varian <Wajib />
                        </legend>
                        <div className="grid grid-cols-2 gap-2">
                            {product.variants.map((v) => (
                                <OptButton
                                    key={v.id}
                                    kind="radio"
                                    on={variantId === v.id}
                                    disabled={!v.is_available}
                                    onClick={() => setVariantId(v.id)}
                                    label={v.name}
                                    price={
                                        v.is_available ? rp(v.price) : 'Habis'
                                    }
                                />
                            ))}
                        </div>
                    </fieldset>
                )}
                {isBundle && (
                    <BundleChoices
                        product={product}
                        picks={picks}
                        onChange={setPicks}
                    />
                )}
                {product.modifier_groups.map((g) => {
                    const radio = g.max <= 1;
                    const required = g.required || g.min > 0;

                    return (
                        <fieldset
                            key={g.id}
                            className="grid gap-2 border-0 p-0"
                        >
                            <legend className="mb-2 flex flex-wrap items-center gap-2 text-[15px] font-bold">
                                {g.name}{' '}
                                {required ? (
                                    <Wajib />
                                ) : (
                                    <span className="text-[13px] font-normal text-[#5B616E]">
                                        opsional
                                        {g.max > 1 ? ` · maks ${g.max}` : ''}
                                    </span>
                                )}
                                {required && g.max > 1 && (
                                    <span className="text-[13px] font-normal text-[#5B616E]">
                                        maks {g.max}
                                    </span>
                                )}
                            </legend>
                            <div
                                className={
                                    radio
                                        ? 'grid grid-cols-2 gap-2'
                                        : 'grid gap-2'
                                }
                            >
                                {g.modifiers.map((m) => {
                                    const on =
                                        picked[g.id]?.includes(m.id) ?? false;

                                    return (
                                        <OptButton
                                            key={m.id}
                                            kind={radio ? 'radio' : 'check'}
                                            on={on}
                                            disabled={!m.is_available}
                                            onClick={() =>
                                                toggle(g.id, m.id, g.max)
                                            }
                                            label={m.name}
                                            price={
                                                !m.is_available
                                                    ? 'Habis'
                                                    : m.price_delta
                                                      ? `+${rp(m.price_delta)}`
                                                      : undefined
                                            }
                                        />
                                    );
                                })}
                            </div>
                        </fieldset>
                    );
                })}
                <label className="grid gap-1.5 text-[15px] font-bold">
                    Catatan untuk dapur
                    <input
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={120}
                        placeholder="Mis. tanpa bawang"
                        aria-label="Catatan untuk dapur"
                        className="h-12 rounded-xl border border-[#D5D9E0] px-3.5 text-base font-normal outline-none placeholder:text-[#5B616E]"
                    />
                </label>
            </div>
        </Sheet>
    );
}

function Wajib() {
    return (
        <span className="inline-flex h-5 items-center rounded-[5px] bg-[#FDECEA] px-1.5 text-[10px] font-bold text-[#B42318]">
            WAJIB
        </span>
    );
}

const MEMBER_FIELD_LABEL: Record<string, string> = {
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

const FIELD_ICON: Record<string, keyof typeof ICONS> = {
    birth_date: 'cal',
    email: 'mail',
    instagram: 'at',
    tiktok: 'at',
    facebook: 'at',
    gender: 'user',
    occupation: 'user',
    address: 'user',
    allergies: 'info',
};

/** Labelled input with a leading icon; the red star marks required fields and nothing marks optional ones. */
function GuestField({
    id,
    label,
    icon,
    required = false,
    value,
    onChange,
    hint,
    type = 'text',
    ...rest
}: {
    id: string;
    label: string;
    icon: keyof typeof ICONS;
    required?: boolean;
    value: string;
    onChange: (v: string) => void;
    hint?: string;
    type?: string;
    maxLength?: number;
    placeholder?: string;
    autoComplete?: string;
}) {
    return (
        <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
                <label
                    htmlFor={id}
                    className="text-[13px] font-semibold text-[#2B303A]"
                >
                    {label}
                    {required && (
                        <span
                            className="text-[#B42318]"
                            aria-label="wajib diisi"
                        >
                            {' '}
                            *
                        </span>
                    )}
                </label>
                {!required && (
                    <span className="rounded-full bg-[#EEF0F4] px-2 py-0.5 text-[11px] font-medium text-[#5B616E]">
                        Opsional
                    </span>
                )}
            </div>
            <div className="group flex h-[52px] items-center overflow-hidden rounded-2xl border border-[#D5D9E2] bg-white transition-colors focus-within:border-[#2340D9] focus-within:ring-4 focus-within:ring-[#2340D9]/15">
                <span className="grid h-full w-12 shrink-0 place-items-center border-r border-[#EDEFF3] bg-[#F7F8FA] text-[#5B616E] transition-colors group-focus-within:text-[#2340D9]">
                    <Ico name={icon} className="size-[18px]" />
                </span>
                <input
                    id={id}
                    type={type}
                    inputMode={type === 'tel' ? 'tel' : undefined}
                    value={value}
                    required={required}
                    onChange={(e) => onChange(e.target.value)}
                    className="h-full min-w-0 flex-1 bg-transparent px-3.5 text-base text-[#0F1115] outline-none placeholder:text-[#9AA0AC]"
                    {...rest}
                />
            </div>
            {hint && <p className="text-xs text-[#5B616E]">{hint}</p>}
        </div>
    );
}

/** Optional sign-up at the end of the order: nothing is asked until the guest switches it on. */
function QrMemberBox({
    member,
    spendShort,
    joining,
    onJoining,
    data,
    onData,
    consent,
    onConsent,
    known,
    onKnown,
}: {
    member: QrMember;
    spendShort: number;
    joining: boolean;
    onJoining: (v: boolean) => void;
    data: Record<string, string>;
    onData: (v: Record<string, string>) => void;
    consent: boolean;
    onConsent: (v: boolean) => void;
    known: boolean;
    onKnown: (v: boolean) => void;
}) {
    const blocked = spendShort > 0 && !known;
    const hint = blocked
        ? `Belanja ${rp(spendShort)} lagi untuk bisa daftar member baru.`
        : member.eligibility === 'min_visits'
          ? `Untuk pelanggan yang sudah ${member.min_visits} kali datang.`
          : member.points_enabled
            ? 'Kumpulkan poin dan dapat promo khusus member.'
            : 'Dapat promo khusus member.';

    return (
        <section
            className={`mb-4 overflow-hidden rounded-2xl border transition-colors ${joining ? 'border-[#B9C5FA] bg-[#F5F7FF]' : 'border-[#E3E6EC] bg-white'} shadow-[0_1px_2px_rgba(15,17,21,0.04)]`}
        >
            <button
                type="button"
                role="switch"
                aria-checked={joining}
                onClick={() => onJoining(!joining)}
                className="flex min-h-[72px] w-full items-center gap-3 p-4 text-left"
            >
                <span
                    className={`grid size-11 shrink-0 place-items-center rounded-full ${joining ? 'bg-[#2340D9] text-white' : 'bg-[#EEF1FE] text-[#2340D9]'}`}
                >
                    <Ico name="star" className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold">
                        Ikut member
                    </span>
                    <span className="block text-[13px] leading-snug text-[#5B616E]">
                        {hint}
                    </span>
                </span>
                <span
                    aria-hidden
                    className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${joining ? 'bg-[#2340D9]' : 'bg-[#C9CED8]'}`}
                >
                    <span
                        className={`absolute top-0.5 size-6 rounded-full bg-white shadow transition-all ${joining ? 'left-[22px]' : 'left-0.5'}`}
                    />
                </span>
            </button>
            {member.points_enabled && (
                <ul
                    aria-label="Cara kerja poin"
                    className="mx-4 mb-4 grid gap-2.5 border-t border-[#E3E6EC] pt-3.5 text-[13px] leading-snug text-[#4A505C]"
                >
                    {[
                        `Setiap belanja ${rp(member.points_per)} dapat 1 poin.`,
                        `1 poin = potongan ${rp(member.point_value)}. Minimal tukar ${member.min_redeem} poin.`,
                        'Poin masuk setelah pesanan dibayar. Tukar di kasir saat membayar.',
                    ].map((t) => (
                        <li key={t} className="flex items-start gap-2.5">
                            <span className="mt-px grid size-5 shrink-0 place-items-center rounded-full bg-[#E4E9FD] text-[#2340D9]">
                                <Ico name="check" className="size-3" />
                            </span>
                            {t}
                        </li>
                    ))}
                </ul>
            )}
            {joining && (
                <div className="grid gap-4 border-t border-[#DCE3FC] p-4">
                    <div
                        role="tablist"
                        className="grid grid-cols-2 gap-1 rounded-xl bg-[#E4E9FD] p-1 text-sm font-semibold"
                    >
                        {(
                            [
                                [false, 'Daftar baru'],
                                [true, 'Sudah member'],
                            ] as const
                        ).map(([v, label]) => (
                            <button
                                key={label}
                                type="button"
                                role="tab"
                                aria-selected={known === v}
                                onClick={() => onKnown(v)}
                                className={`h-10 rounded-lg transition-colors ${known === v ? 'bg-white text-[#0F1115] shadow-sm' : 'text-[#4A505C]'}`}
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    {known ? (
                        <p className="flex gap-2 text-[13px] leading-snug text-[#4A505C]">
                            <Ico
                                name="info"
                                className="mt-0.5 size-4 text-[#2340D9]"
                            />
                            Cukup isi nomor WhatsApp yang terdaftar di atas.
                            Poin dan promo member langsung dipakai.
                        </p>
                    ) : (
                        <>
                            {Object.entries(member.fields).map(([k, rule]) =>
                                k === 'gender' ? (
                                    <div key={k} className="grid gap-1.5">
                                        <span className="text-sm font-semibold">
                                            {MEMBER_FIELD_LABEL[k]}
                                            {rule === 'required' && (
                                                <span
                                                    className="text-[#B42318]"
                                                    aria-label="wajib diisi"
                                                >
                                                    {' '}
                                                    *
                                                </span>
                                            )}
                                        </span>
                                        <div className="grid grid-cols-2 gap-2">
                                            {(
                                                [
                                                    ['female', 'Perempuan'],
                                                    ['male', 'Laki-laki'],
                                                ] as const
                                            ).map(([v, l]) => (
                                                <button
                                                    key={v}
                                                    type="button"
                                                    aria-pressed={data[k] === v}
                                                    onClick={() =>
                                                        onData({
                                                            ...data,
                                                            [k]:
                                                                data[k] === v
                                                                    ? ''
                                                                    : v,
                                                        })
                                                    }
                                                    className={`h-12 rounded-xl border text-sm font-semibold ${data[k] === v ? 'border-[#2340D9] bg-white text-[#2340D9] ring-4 ring-[#2340D9]/15' : 'border-transparent bg-[#F3F4F7]'}`}
                                                >
                                                    {l}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                ) : (
                                    <GuestField
                                        key={k}
                                        id={`qr-member-${k}`}
                                        label={MEMBER_FIELD_LABEL[k] ?? k}
                                        icon={FIELD_ICON[k] ?? 'user'}
                                        required={rule === 'required'}
                                        value={data[k] ?? ''}
                                        onChange={(v) =>
                                            onData({ ...data, [k]: v })
                                        }
                                        type={
                                            k === 'birth_date'
                                                ? 'date'
                                                : k === 'email'
                                                  ? 'email'
                                                  : 'text'
                                        }
                                        placeholder={
                                            k === 'instagram' ||
                                            k === 'tiktok' ||
                                            k === 'facebook'
                                                ? '@username'
                                                : k === 'email'
                                                  ? 'nama@email.com'
                                                  : undefined
                                        }
                                    />
                                ),
                            )}
                            <label className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl border border-[#D5D9E2] bg-white p-3.5 text-[13px] leading-snug text-[#4A505C] transition-colors has-[:checked]:border-[#2340D9]">
                                <input
                                    type="checkbox"
                                    className="mt-0.5 size-5 shrink-0 accent-[#2340D9]"
                                    checked={consent}
                                    onChange={(e) =>
                                        onConsent(e.target.checked)
                                    }
                                />
                                Boleh dihubungi lewat WhatsApp untuk info promo.
                            </label>
                        </>
                    )}
                </div>
            )}
        </section>
    );
}
