import { Head, Link, router, usePage } from '@inertiajs/react';
import {
    Ban,
    QrCode,
    ChevronLeft,
    ChevronUp,
    Search,
    ShoppingBag,
    UtensilsCrossed,
    WifiOff,
    X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { AccountMenu } from '@/components/pos/account-menu';
import { FloorPagesMenu } from '@/components/pos/floor-pages-menu';
import { CallModal } from '@/components/pos/call-modal';
import { CallsBar } from '@/components/pos/calls-bar';
import { IncomingBar, type Incoming } from '@/components/pos/incoming-bar';
import { SoldOutDialog } from '@/components/pos/sold-out-dialog';
import { DiscountDialog } from '@/components/pos/discount-dialog';
import { HistoryDialog } from '@/components/pos/history-dialog';
import { ModifierSheet } from '@/components/pos/modifier-sheet';
import { canQuickAdd, flatModifierIds, modifierLabels } from '@/lib/modifiers';
import { OpenShiftDialog } from '@/components/pos/open-shift-dialog';
import { Modal } from '@/components/pos/modal';
import { GroupTablesDialog } from '@/components/pos/group-tables-dialog';
import { MoveDialog } from '@/components/pos/move-dialog';
import { OfflineSales } from '@/components/pos/offline-sales';
import { registerShell } from '@/lib/offline';
import { DevicePrinting } from '@/components/pos/device-printing';
import { OrderPanel } from '@/components/pos/order-panel';
import type { PanelActions, PickState } from '@/components/pos/order-panel';
import { DepositPicker } from '@/components/pos/deposit-picker';
import { PaymentDialog } from '@/components/pos/payment-dialog';
import { usePinGate } from '@/components/pos/pin-gate';
import { ProductGrid } from '@/components/pos/product-grid';
import { QrInbox } from '@/components/pos/qr-inbox';
import { ReasonDialog } from '@/components/pos/reason-dialog';
import { ReceiptView } from '@/components/pos/receipt-view';
import { SplitDialog } from '@/components/pos/split-dialog';
import { matchesTableQuery, since, TableMap } from '@/components/pos/table-map';
import { Field, MoneyInput, Select } from '@/components/pos/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Sheet,
    SheetContent,
    SheetDescription,
    SheetHeader,
    SheetTitle,
} from '@/components/ui/sheet';
import { useIsPhone } from '@/hooks/use-mobile';
import { useRealtime } from '@/hooks/use-realtime';
import { useServiceCalls } from '@/hooks/use-service-calls';
import { useKeepAwake } from '@/hooks/use-keep-awake';
import { useSound } from '@/hooks/use-sound';
import { staffAlert } from '@/lib/staff-alert';
import { t } from '@/lang';
import { api, ApiError } from '@/lib/api';
import { rupiah, timeId, uuid } from '@/lib/format';
import {
    bluetoothPrinterName,
    bluetoothSupported,
    getPrinterPrefs,
    listPrinters,
    pairBluetoothPrinter,
    printKitchenTicket,
    printTest,
    printReceipt,
    savePrinterPrefs,
} from '@/lib/print';
import type { TicketData } from '@/lib/escpos';
import type { PrinterPrefs } from '@/lib/print';
import { cn } from '@/lib/utils';
import { NotificationBell } from '@/components/notification-bell';
import type {
    Bill,
    CartLine,
    Category,
    DiscountPreset,
    FloorTable,
    Order,
    OrderItem,
    Payment,
    PaymentMethod,
    PosState,
    Product,
    Receipt,
    ServiceCall,
} from '@/types/pos';

type Props = {
    offline: { enabled: boolean; outlet: string };
    device_printers: { id: number; name: string; paper_width: number }[];
    discountPresets: DiscountPreset[];
    menu: Category[];
    paymentMethods: PaymentMethod[];
    shift: {
        id: number;
        opened_at: string;
        mine: boolean;
        owner: string | null;
    } | null;
    suggestedOpening: number;
    can: {
        pay: boolean;
        void: boolean;
        refund: boolean;
        discount: boolean;
        discount_custom: boolean;
        open_shift: boolean;
        mark_sold_out: boolean;
        handle_calls: boolean;
        confirm_qr: boolean;
        reprint_receipt: boolean;
        reprint_ticket: boolean;
        group_tables: boolean;
        create_order: boolean;
    };
    settings: {
        discount_limit_percent: number;
        qr_alert_seconds: number;
        keep_ringing: boolean;
        repeat_seconds: number;
        quick_cash: number[];
        receipt_whatsapp: boolean;
        kds_enabled: boolean;
        outlet_id: number;
    };
    state: PosState;
    calls: ServiceCall[];
};

type Ctx = {
    type: 'dine_in' | 'takeaway' | 'online';
    table: FloorTable | null;
    platform: string;
    customer_name: string;
    customer_phone: string;
};

type Dialog =
    | { kind: 'pay'; bill: Bill }
    | { kind: 'dp'; bill: Bill }
    | { kind: 'split' }
    | { kind: 'discount'; item: OrderItem | null }
    | { kind: 'void-item'; item: OrderItem }
    | { kind: 'comp'; item: OrderItem }
    | { kind: 'void-order' }
    | { kind: 'refund'; payment: Payment }
    | { kind: 'move' }
    | { kind: 'group-tables' }
    | { kind: 'allocate'; bill: Bill }
    | {
          kind: 'receipt';
          receipt: Receipt;
          note?: string;
          billId?: number;
          /** Set on a pre-bill: the bill can also go to the bill printer. */
          prebillOrderId?: number;
          /** Set when only one bill of a split order is printed. */
          prebillBillId?: number;
      }
    | { kind: 'printer' }
    | { kind: 'soldout' }
    | { kind: 'history' }
    | { kind: 'shift' }
    | null;

/** An unconfirmed QR order nags this many times, then leaves it to the red QR button. */
const MAX_REALERTS = 3;

export default function PosPage(props: Props) {
    const { menu, paymentMethods, can, settings } = props;
    const [state, setState] = useState<PosState>(props.state);
    const [ctx, setCtx] = useState<Ctx | null>(null);
    const [order, setOrder] = useState<Order | null>(null);
    const [cart, setCart] = useState<CartLine[]>([]);
    const [view, setView] = useState<'tables' | 'menu'>('tables');
    const [tableQuery, setTableQuery] = useState('');
    const [picking, setPicking] = useState<Product | null>(null);
    const [dialog, setDialog] = useState<Dialog>(null);
    const [inbox, setInbox] = useState(false);
    const [sheet, setSheet] = useState(false);
    const [cartBump, setCartBump] = useState(false);
    const isPhone = useIsPhone();
    // A cashier who arrives without an open shift is asked once per session to open one, right here.
    const [openingShift, setOpeningShift] = useState(() => {
        try {
            return (
                !props.shift &&
                props.can.open_shift &&
                sessionStorage.getItem('pos-shift-prompt') === null
            );
        } catch {
            return false;
        }
    });
    const closeShiftPrompt = () => {
        setOpeningShift(false);

        try {
            sessionStorage.setItem('pos-shift-prompt', '1');
        } catch {
            // private mode: the prompt may show again after a reload, which is harmless
        }
    };
    const [sending, setSending] = useState(false);
    const pin = usePinGate();
    const brand = usePage().props.brand;
    const routing = usePage().props.print_routing as {
        receipt: boolean;
        bill: boolean;
        ticket: boolean;
    };
    const sound = useSound();
    useKeepAwake();
    const serviceCalls = useServiceCalls(
        settings.outlet_id,
        'pos',
        props.calls,
        sound,
        can.handle_calls,
        settings.keep_ringing,
        settings.repeat_seconds,
    );
    const alerted = useRef<Record<number, number>>({});
    const alertCount = useRef<Record<number, number>>({});
    const pendingCount = state.pending_qr.length;
    // A device with its own printer (a waiter's Bluetooth one) prints the pre-bill there, never on the bar's bill printer.
    const device = getPrinterPrefs();
    const offerBillPrinter =
        dialog?.kind === 'receipt' &&
        !!dialog.prebillOrderId &&
        routing.bill &&
        device.method === 'qz' &&
        !device.enabled;

    // One notification per QR round, whichever arrives first: WebSocket event or the polled state.
    const seenQr = useRef(
        new Set<number>([
            ...props.state.pending_qr.map((r) => r.id),
            ...props.state.recent_qr.map((r) => r.id),
        ]),
    );
    const [incoming, setIncoming] = useState<Incoming[]>([]);
    const addIncoming = useCallback((item: Incoming) => {
        setIncoming((list) =>
            list.some((i) => i.id === item.id) ? list : [...list, item],
        );
    }, []);

    // Keep ringing until every incoming order / QRIS payment is acknowledged.
    useEffect(() => {
        if (incoming.length === 0 || !settings.keep_ringing) {
            return;
        }

        const id = window.setInterval(
            () => {
                sound.beep('order');
                staffAlert(
                    t('Pesanan masih menunggu'),
                    t(
                        'Buka kasir untuk melihat pesanan yang belum dikonfirmasi.',
                    ),
                    'pos-waiting',
                );
            },
            Math.max(2, settings.repeat_seconds) * 1000,
        );

        return () => window.clearInterval(id);
    }, [
        incoming.length,
        settings.keep_ringing,
        settings.repeat_seconds,
        sound,
    ]);

    const notifyQr = useCallback(
        (
            roundId: number,
            table: string | null,
            who: string | null,
            auto: boolean,
            orderId?: number | null,
            stations?: string[],
        ) => {
            if (seenQr.current.has(roundId)) {
                return;
            }

            seenQr.current.add(roundId);
            sound.beep('order');
            // name the stations the items really go to; only a bar order must not say "dapur"
            const to = stations?.length ? stations.join(' & ') : t('dapur');
            const title = auto
                ? `${t('Pesanan QR masuk')} ${to}`
                : t('Pesanan QR baru');
            const text = `${title}: ${table ?? ''} · ${who ?? ''}`;
            toast(text, { duration: 10000 });
            staffAlert(title, `${table ?? ''} · ${who ?? ''}`, `qr-${roundId}`);

            // Auto-confirmed orders need no action, so the inbox stays closed; they stay on the bar until acknowledged.
            if (!auto) {
                setInbox(true);
            } else {
                addIncoming({
                    id: `qr-${roundId}`,
                    kind: 'order',
                    text: `${t('Pesanan masuk')} ${to}: ${table ?? ''} · ${who ?? ''}`,
                    orderId: orderId ?? undefined,
                });
            }
        },
        [sound, addIncoming],
    );

    const refresh = useCallback(async () => {
        try {
            setState(await api<PosState>('GET', '/pos/state'));
        } catch {
            // transient; polling/realtime will retry
        }
    }, []);

    const reloadOrder = useCallback(
        async (id: number): Promise<Order | null> => {
            try {
                const o = (
                    await api<{ order: Order }>('GET', `/pos/orders/${id}`)
                ).order;
                setOrder(o);

                return o;
            } catch {
                return null;
            }
        },
        [],
    );

    const orderRef = useRef<Order | null>(null);
    useEffect(() => {
        orderRef.current = order;
    }, [order]);

    useEffect(() => {
        registerShell(props.offline.enabled);
    }, [props.offline.enabled]);

    const { online } = useRealtime(
        [
            {
                channel: `outlet.${settings.outlet_id}.orders`,
                events: [
                    'QrOrderSubmitted',
                    'OrderRoundConfirmed',
                    'OrderItemStatusChanged',
                    'OrderPaid',
                    'OnlinePaymentReceived',
                    'ProductAvailabilityChanged',
                ],
            },
            {
                channel: `outlet.${settings.outlet_id}.menu`,
                private: false,
                events: ['ProductAvailabilityChanged'],
            },
        ],
        (event, payload) => {
            const p = payload as {
                orderId?: number;
                customerName?: string;
                tableName?: string;
                label?: string;
                status?: string;
                autoConfirmed?: boolean;
                roundId?: number;
                stationNames?: string[];
                amount?: number;
            };
            void refresh();

            if (p.orderId && orderRef.current?.id === p.orderId) {
                void reloadOrder(p.orderId);
            }

            if (event === 'QrOrderSubmitted' && p.roundId) {
                notifyQr(
                    p.roundId,
                    p.tableName ?? null,
                    p.customerName ?? null,
                    !!p.autoConfirmed,
                    p.orderId,
                    p.stationNames,
                );
            }

            if (event === 'OnlinePaymentReceived') {
                sound.beep('order');
                const text = `${t('Pembayaran QRIS masuk')}: ${p.tableName ?? ''} · ${rupiah(p.amount ?? 0)}`;
                staffAlert(
                    t('Pembayaran QRIS masuk'),
                    `${p.tableName ?? ''} · ${rupiah(p.amount ?? 0)}`,
                    `pay-${p.orderId}`,
                );
                addIncoming({
                    id: `pay-${p.orderId}-${p.amount}-${Date.now()}`,
                    kind: 'payment',
                    text,
                    orderId: p.orderId,
                });
            }

            if (event === 'OrderItemStatusChanged' && p.status === 'ready') {
                sound.beep('ready');
                toast.success(p.label || t('Item siap diantar'));
                staffAlert(
                    t('Item siap diantar'),
                    p.label || t('Ada item yang siap diantar.'),
                    `ready-${p.orderId ?? 'item'}`,
                );
            }
        },
        refresh,
    );

    // Fallback when the WebSocket is down: new rounds show up in the polled state.
    useEffect(() => {
        state.pending_qr.forEach((r) =>
            notifyQr(
                r.id,
                r.table,
                r.customer_name,
                false,
                r.order_id,
                r.stations,
            ),
        );
        state.recent_qr.forEach((r) =>
            notifyQr(
                r.id,
                r.table,
                r.customer_name,
                true,
                r.order_id,
                r.stations,
            ),
        );
    }, [state.pending_qr, state.recent_qr, notifyQr]);

    // Re-alert (sound + toast) for QR orders left unconfirmed longer than the configured time.
    useEffect(() => {
        const id = window.setInterval(() => {
            const now = Date.now();

            for (const r of state.pending_qr) {
                const waited = (now - new Date(r.created_at).getTime()) / 1000;
                const last =
                    alerted.current[r.id] ?? new Date(r.created_at).getTime();

                const gap = settings.keep_ringing
                    ? settings.repeat_seconds
                    : settings.qr_alert_seconds;

                if (
                    waited >= gap &&
                    now - last >= gap * 1000 &&
                    (settings.keep_ringing ||
                        (alertCount.current[r.id] ?? 0) < MAX_REALERTS)
                ) {
                    alerted.current[r.id] = now;
                    alertCount.current[r.id] =
                        (alertCount.current[r.id] ?? 0) + 1;
                    sound.beep('alert');
                    staffAlert(
                        t('QR belum dikonfirmasi'),
                        `${r.table ?? ''} · ${r.customer_name}`,
                        `qr-wait-${r.id}`,
                    );

                    if ((alertCount.current[r.id] ?? 0) <= 1) {
                        toast.warning(
                            `${t('QR belum dikonfirmasi')}: ${r.table ?? ''} · ${r.customer_name}`,
                        );
                    }
                }
            }
        }, 1000);

        return () => window.clearInterval(id);
    }, [
        state.pending_qr,
        settings.qr_alert_seconds,
        settings.keep_ringing,
        settings.repeat_seconds,
        sound,
    ]);

    const soldOut = state.sold_out;

    // A call the cashier postponed stays hidden until the table rings again; answering it anywhere closes the modal.
    const [postponed, setPostponed] = useState<Record<number, string>>({});
    const callQueue = can.handle_calls
        ? serviceCalls.calls.filter((c) => postponed[c.id] !== c.rang_at)
        : [];
    const activeCall = callQueue[0] ?? null;
    const callTable = activeCall
        ? state.floor
              .flatMap((a) => a.tables)
              .find((tb) => tb.id === activeCall.table_id)
        : undefined;
    const laterCall = (c: ServiceCall) =>
        setPostponed((m) => ({ ...m, [c.id]: c.rang_at }));

    /** Pre-bill of an order: asks for the bill, then shows it (and offers the bill printer). */
    const requestBillFor = async (orderId: number): Promise<boolean> => {
        const r = await guard(() =>
            api<{ order: Order }>(
                'POST',
                `/pos/orders/${orderId}/bill-request`,
            ),
        );

        if (r) {
            apply(r.order);
            const open = r.order.bills.filter(
                (b) => b.status === 'unpaid' && !b.is_unallocated,
            );

            if (open.length > 1) {
                toast.success(
                    t(
                        'Bill diminta. Ketuk Bill di tiap tagihan untuk mencetak.',
                    ),
                );

                return true;
            }

            const bill = open[0] ?? r.order.bills[0];
            const rc = await guard(() =>
                api<{ receipt: Receipt }>(
                    'GET',
                    `/pos/bills/${bill.id}/receipt`,
                ),
            );

            if (rc) {
                setDialog({
                    kind: 'receipt',
                    prebillOrderId: r.order.id,
                    prebillBillId: open.length === 1 ? bill.id : undefined,
                    receipt: {
                        ...rc.receipt,
                        footer: t('PRE-BILL: belum dibayar'),
                    },
                });
            }
        }

        return !!r;
    };

    const selectTable = (tb: FloorTable) => {
        setCtx({
            type: 'dine_in',
            table: tb,
            platform: '',
            customer_name: '',
            customer_phone: '',
        });
        setCart([]);
        setOrder(null);
        setTableQuery('');

        if (tb.order) {
            void reloadOrder(tb.order.id);
        }

        setView('menu');
    };

    const openTakeaways = useMemo(
        () =>
            state.takeaway_orders.filter((o) =>
                matchesTableQuery(
                    tableQuery,
                    o.customer_name,
                    o.call_number,
                    o.platform,
                    o.number,
                ),
            ),
        [state.takeaway_orders, tableQuery],
    );

    const openTakeaway = (
        type: 'takeaway' | 'online' | 'dine_in',
        platform = '',
    ) => {
        setCtx({
            type,
            table: null,
            platform,
            customer_name: '',
            customer_phone: '',
        });
        setCart([]);
        setOrder(null);
        setTableQuery('');
        setView('menu');
    };

    const openExisting = async (id: number) => {
        setTableQuery('');
        const o = await reloadOrder(id);
        setCtx({
            type: o?.type ?? 'takeaway',
            table: null,
            platform: o?.platform ?? '',
            customer_name: o?.customer_name ?? '',
            customer_phone: o?.customer_phone ?? '',
        });
        setView('menu');
    };

    const pick = (p: Product, opts?: { customize?: boolean }) => {
        if (!ctx) {
            toast.info(t('Pilih meja atau tipe order dulu.'));
            setView('tables');

            return;
        }

        // Long-press / right-click opens the sheet; otherwise one tap adds with defaults.
        if (opts?.customize || !canQuickAdd(p)) {
            setPicking(p);

            return;
        }

        const modifierIds = flatModifierIds(p.modifier_groups);
        const names = modifierLabels(p.modifier_groups, modifierIds);
        addLine({
            key: uuid(),
            product: p,
            variantId: null,
            modifierIds,
            qty: 1,
            note: '',
            unitPrice: p.price,
            label: [p.name, names.length ? `· ${names.join(', ')}` : '']
                .filter(Boolean)
                .join(' '),
        });
    };

    const addLine = (line: CartLine) =>
        setCart((c) => {
            const same = c.find(
                (x) =>
                    x.product.id === line.product.id &&
                    x.variantId === line.variantId &&
                    x.note === line.note &&
                    JSON.stringify(x.parts ?? null) ===
                        JSON.stringify(line.parts ?? null) &&
                    [...x.modifierIds].sort((a, b) => a - b).join() ===
                        [...line.modifierIds].sort((a, b) => a - b).join(),
            );

            return same
                ? c.map((x) =>
                      x === same
                          ? { ...x, qty: Math.min(99, x.qty + line.qty) }
                          : x,
                  )
                : [...c, line];
        });

    const send = async (): Promise<Order | null> => {
        if (!ctx || cart.length === 0 || sending) {
            return null;
        }

        setSending(true);

        try {
            const res = await api<{ order: Order; sent_to?: string[] }>(
                'POST',
                '/pos/orders',
                {
                    type: ctx.type,
                    table_id: ctx.table?.id ?? null,
                    order_id: order?.id ?? null,
                    counter: ctx.type === 'dine_in' && !ctx.table,
                    platform: ctx.platform || null,
                    customer_name: ctx.customer_name.trim() || null,
                    customer_phone: ctx.customer_phone.trim() || null,
                    items: cart.map((l) => ({
                        product_id: l.product.id,
                        variant_id: l.variantId,
                        modifier_ids: l.modifierIds,
                        parts: l.parts,
                        qty: l.qty,
                        note: l.note || null,
                    })),
                },
            );
            setOrder(res.order);
            setCart([]);
            toast.success(
                res.order.call_number
                    ? `${t('Terkirim')} · ${t('Nomor panggil')} ${res.order.call_number}`
                    : res.sent_to?.length
                      ? `${t('Terkirim ke')} ${res.sent_to.join(' & ')}.`
                      : t('Terkirim ke dapur.'),
            );
            setSheet(false);
            void refresh();

            return res.order;
        } catch (e) {
            toast.error(
                e instanceof ApiError
                    ? e.message
                    : t('Gagal mengirim pesanan.'),
            );

            return null;
        } finally {
            setSending(false);
        }
    };

    /** Payments are only taken inside an open shift; without one, offer to open it instead of failing later. */
    const requireShift = (): boolean => {
        if (props.shift) {
            return true;
        }

        toast.error(t('Buka shift dulu sebelum menerima pembayaran.'));

        if (can.open_shift) {
            setOpeningShift(true);
        }

        return false;
    };

    /** Walk-in at the counter: order goes to the kitchen and the payment screen opens at once. */
    const sendAndPay = async () => {
        if (!requireShift()) {
            return;
        }

        const placed = await send();
        const bill = placed?.bills.find(
            (b) => b.status === 'unpaid' && !b.is_unallocated,
        );

        if (placed && bill) {
            setDialog({ kind: 'pay', bill });
        }
    };

    const apply = (o: Order, message?: string) => {
        setOrder(o);
        void refresh();

        if (message) {
            toast.success(message);
        }
    };

    const guard = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
        try {
            return await fn();
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));

            return undefined;
        }
    };

    /** The job is queued either way; warn when the print bridge on the PC is not polling, since nothing prints until it is. */
    const queuedToast = (bridgeOnline: boolean) =>
        bridgeOnline
            ? toast.success(t('Struk dikirim ke antrean printer.'))
            : toast.warning(
                  t(
                      'Struk masuk antrean, tapi jembatan printer di PC tidak aktif. Nyalakan jembatan agar struk tercetak.',
                  ),
              );

    const showReceipt = async (bill: Bill, copy: boolean) => {
        if (copy && routing.receipt) {
            const q = await guard(() =>
                api<{ queued: number; bridge_online: boolean }>(
                    'POST',
                    `/pos/bills/${bill.id}/print`,
                ),
            );

            if (q) {
                queuedToast(q.bridge_online);
            }

            return;
        }

        const r = await guard(() =>
            copy
                ? api<{ receipt: Receipt }>(
                      'POST',
                      `/pos/bills/${bill.id}/reprint`,
                  )
                : api<{ receipt: Receipt }>(
                      'GET',
                      `/pos/bills/${bill.id}/receipt`,
                  ),
        );

        if (r) {
            const how = routing.receipt
                ? 'queue'
                : copy || getPrinterPrefs().auto
                  ? await printReceipt(r.receipt)
                  : undefined;
            if (
                !getPrinterPrefs().preview &&
                (how === 'qz' || how === 'queue')
            ) {
                toast.success(t('Struk dikirim ke printer.'));

                return;
            }

            setDialog({
                kind: 'receipt',
                receipt: r.receipt,
                billId: bill.id,
                note:
                    how === 'qz' || how === 'queue'
                        ? t('Struk dikirim ke printer.')
                        : undefined,
            });
        }
    };

    const actions: PanelActions = {
        send: () => void send(),
        sendAndPay: () => void sendAndPay(),
        sending,
        setQty: (key, d) =>
            setCart((c) =>
                c.map((l) =>
                    l.key === key
                        ? { ...l, qty: Math.max(1, Math.min(99, l.qty + d)) }
                        : l,
                ),
            ),
        remove: (key) => setCart((c) => c.filter((l) => l.key !== key)),
        setNote: (key, note) =>
            setCart((c) => c.map((l) => (l.key === key ? { ...l, note } : l))),
        voidItem: (item) => setDialog({ kind: 'void-item', item }),
        comp: (item) => setDialog({ kind: 'comp', item }),
        discount: (item) => setDialog({ kind: 'discount', item }),
        removeDiscount: async (id) => {
            const r = await guard(() =>
                api<{ order: Order }>('DELETE', `/pos/discounts/${id}`),
            );

            if (r) {
                apply(r.order);
            }
        },
        pay: (bill) => {
            if (requireShift()) {
                setDialog({ kind: 'pay', bill });
            }
        },
        closeZero: async () => {
            const r =
                order &&
                (await guard(() =>
                    api<{ order: Order }>(
                        'POST',
                        `/pos/orders/${order.id}/close-zero`,
                    ),
                ));

            if (r) {
                apply(r.order, t('Order ditutup.'));
            }
        },
        split: () => setDialog({ kind: 'split' }),
        allocate: (bill) => setDialog({ kind: 'allocate', bill }),
        billRequest: async () => {
            if (order) {
                await requestBillFor(order.id);
            }
        },
        voidOrder: () => setDialog({ kind: 'void-order' }),
        move: () => setDialog({ kind: 'move' }),
        reprint: (bill) => void showReceipt(bill, true),
        reprintTicket: async (roundId) => {
            const r = await guard(() =>
                api<{ queued: number; ticket: TicketData | null }>(
                    'POST',
                    `/pos/rounds/${roundId}/reprint-ticket`,
                ),
            );

            if (!r) {
                return;
            }

            if (r.queued > 0) {
                toast.success(t('Tiket dikirim ulang ke printer.'));
            } else if (r.ticket) {
                const ok = await printKitchenTicket(r.ticket);
                toast[ok ? 'success' : 'error'](
                    ok ? t('Tiket dicetak.') : t('Printer belum diatur.'),
                );
            } else {
                toast.error(t('Tidak ada item untuk dicetak.'));
            }
        },
        billOf: async (bill) => {
            const rc = await guard(() =>
                api<{ receipt: Receipt }>(
                    'GET',
                    `/pos/bills/${bill.id}/receipt`,
                ),
            );

            if (rc && order) {
                setDialog({
                    kind: 'receipt',
                    prebillOrderId: order.id,
                    prebillBillId: bill.id,
                    receipt: {
                        ...rc.receipt,
                        footer: t('PRE-BILL: belum dibayar'),
                    },
                });
            }
        },
        refund: (payment) => setDialog({ kind: 'refund', payment }),
        clear: () => setCart([]),
    };

    const title = useMemo(() => {
        if (!ctx) {
            return t('Pilih meja / tipe order');
        }

        if (ctx.table) {
            return ctx.table.name;
        }

        if (order?.call_number) {
            return `${order.type === 'dine_in' ? t('Dine-in') : 'Takeaway'} ${order.call_number}`;
        }

        if (ctx.type === 'online') {
            return `Online ${ctx.platform}`;
        }

        return ctx.type === 'dine_in' ? t('Dine-in (bayar dulu)') : 'Takeaway';
    }, [ctx, order]);

    const cartCount = cart.reduce((s, l) => s + l.qty, 0);
    const cartTotal = cart.reduce((s, l) => s + l.unitPrice * l.qty, 0);
    const prevCartCount = useRef(cartCount);
    useEffect(() => {
        if (cartCount > prevCartCount.current) {
            setCartBump(true);
            const t = window.setTimeout(() => setCartBump(false), 450);
            prevCartCount.current = cartCount;

            return () => window.clearTimeout(t);
        }
        prevCartCount.current = cartCount;
    }, [cartCount]);

    // --- "Bayar per item": pick items + qty, see the server-priced total, pay only those.
    const [pickOn, setPickOn] = useState(false);
    const [pickQty, setPickQty] = useState<Record<number, number>>({});
    const [pickPreview, setPickPreview] = useState<PickState['preview']>(null);
    const [pickBusy, setPickBusy] = useState(false);
    const orderId = order?.id ?? null;

    // On phones the order lives in a bottom sheet; close it when a dialog (payment, receipt...) opens.
    // Two layers (sheet + dialog) cannot be open together, so the sheet steps aside and comes back when the dialog is
    // done: applying a discount or voiding an item should not send the cashier back to the cart button.
    const sheetState = useRef({ open: false, hasOrder: false, reopen: false });
    sheetState.current.open = sheet;
    sheetState.current.hasOrder = ctx !== null || cart.length > 0;
    useEffect(() => {
        const st = sheetState.current;

        if (dialog) {
            if (st.open) {
                st.reopen = true;
                setSheet(false);
            }
        } else if (st.reopen) {
            st.reopen = false;

            if (st.hasOrder) {
                setSheet(true);
            }
        }
    }, [dialog]);

    useEffect(() => {
        setPickOn(false);
        setPickQty({});
        setPickPreview(null);
    }, [orderId]);

    useEffect(() => {
        const items = Object.entries(pickQty)
            .filter(([, q]) => q > 0)
            .map(([id, qty]) => ({ order_item_id: Number(id), qty }));

        if (!pickOn || !orderId || items.length === 0) {
            setPickPreview(null);

            return;
        }

        const timer = window.setTimeout(() => {
            api<NonNullable<PickState['preview']>>(
                'POST',
                `/pos/orders/${orderId}/carve/preview`,
                { items },
            )
                .then(setPickPreview)
                .catch((e) => {
                    setPickPreview(null);
                    toast.error(
                        e instanceof ApiError
                            ? e.message
                            : t('Gagal menghitung.'),
                    );
                });
        }, 250);

        return () => window.clearTimeout(timer);
    }, [pickOn, pickQty, orderId]);

    const payPick: PickState = {
        active: pickOn,
        qty: pickQty,
        supported:
            !!order &&
            order.is_editable &&
            order.grand_total > 0 &&
            order.bills.every((b) => !b.mode || b.mode === 'item') &&
            order.rounds.every((r) => r.status !== 'pending'),
        available: (item) =>
            item.qty -
            (order?.bills
                .filter((b) => b.paid_total > 0 || b.status === 'paid')
                .flatMap((b) => b.items)
                .filter((x) => x.order_item_id === item.id)
                .reduce((a, x) => a + x.qty, 0) ?? 0),
        set: (id, qty) => setPickQty((q) => ({ ...q, [id]: qty })),
        toggle: () => {
            setPickOn((on) => !on);
            setPickQty({});
        },
        busy: pickBusy,
        preview: pickPreview,
        submit: async () => {
            if (!order || pickBusy) {
                return;
            }

            setPickBusy(true);

            try {
                const res = await api<{ order: Order; bill_id: number }>(
                    'POST',
                    `/pos/orders/${order.id}/carve`,
                    {
                        items: Object.entries(pickQty)
                            .filter(([, q]) => q > 0)
                            .map(([id, qty]) => ({
                                order_item_id: Number(id),
                                qty,
                            })),
                    },
                );
                const bill = res.order.bills.find((b) => b.id === res.bill_id);
                apply(res.order);
                setPickOn(false);
                setPickQty({});
                setPickPreview(null);

                if (bill && requireShift()) {
                    setDialog({ kind: 'pay', bill });
                }
            } catch (e) {
                toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
            } finally {
                setPickBusy(false);
            }
        },
    };

    const panel = (
        <OrderPanel
            pick={payPick}
            showKitchenStatus={settings.kds_enabled}
            title={title}
            subtitle={order?.number}
            order={order}
            cart={cart}
            can={can}
            actions={actions}
            guest={
                ctx &&
                (ctx.type === 'takeaway' ||
                    ctx.type === 'online' ||
                    (ctx.type === 'dine_in' && !ctx.table))
                    ? {
                          name: ctx.customer_name,
                          phone: ctx.customer_phone,
                          show: true,
                      }
                    : undefined
            }
            onOrder={(o) => apply(o)}
            onGuestChange={(next) =>
                setCtx((c) =>
                    c
                        ? {
                              ...c,
                              customer_name: next.name,
                              customer_phone: next.phone,
                          }
                        : c,
                )
            }
        />
    );

    return (
        <>
            <Head title="Kasir" />
            <div className="flex h-dvh flex-col bg-background">
                <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-1.5 border-b bg-card px-3 py-2 min-[600px]:min-h-12 min-[600px]:gap-x-1.5 min-[600px]:px-3 min-[600px]:py-1.5 xl:min-h-16 xl:gap-x-2 xl:px-5 xl:py-2">
                    {view === 'menu' && (ctx || order) ? (
                        <button
                            type="button"
                            onClick={() => setView('tables')}
                            className="flex h-11 shrink-0 items-center gap-0.5 rounded-[10px] border bg-card px-2.5 pr-3.5 text-sm font-semibold min-[600px]:h-10 xl:h-11"
                            aria-label={t('Kembali ke meja')}
                        >
                            <ChevronLeft className="size-5" aria-hidden />
                            {t('Meja')}
                        </button>
                    ) : null}
                    <div className="flex min-w-0 flex-1 flex-col leading-tight sm:flex-initial">
                        {isPhone && view === 'menu' && (ctx || order) ? (
                            <>
                                <span className="truncate font-display text-lg font-semibold">
                                    {title}
                                </span>
                                <span className="truncate text-xs text-muted-foreground">
                                    {order?.customer_name ||
                                        order?.number ||
                                        brand.name}
                                </span>
                            </>
                        ) : (
                            <Link
                                href="/"
                                className="flex min-w-0 flex-col leading-tight"
                            >
                                <span className="truncate font-display text-lg font-semibold">
                                    {t('Kasir')}
                                </span>
                                <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:block">
                                    {brand.name}
                                </span>
                            </Link>
                        )}
                    </div>
                    {/* status pills: on a narrow screen they sit on their own row under the title, wider they follow it */}
                    <div className="order-last flex basis-full items-center gap-2 sm:order-none sm:basis-auto">
                        {(props.shift || can.pay) && (
                            <Link
                                href="/shift"
                                title={t('Kas masuk/keluar dan tutup shift')}
                                className={cn(
                                    'flex h-9 min-w-0 items-center gap-1.5 truncate rounded-full px-3 text-xs font-semibold sm:ml-2',
                                    props.shift
                                        ? 'bg-success-soft text-success'
                                        : 'bg-warning-soft text-warning',
                                )}
                            >
                                <span
                                    aria-hidden
                                    className={cn(
                                        'size-1.5 shrink-0 rounded-full',
                                        props.shift
                                            ? 'bg-success'
                                            : 'bg-warning',
                                    )}
                                />
                                <span className="hidden xl:inline">
                                    {props.shift
                                        ? `${t('Shift buka')} · ${timeId(props.shift.opened_at)}${
                                              !props.shift.mine &&
                                              props.shift.owner
                                                  ? ` · ${props.shift.owner}`
                                                  : ''
                                          }`
                                        : t('Shift belum dibuka')}
                                </span>
                                <span className="hidden sm:inline xl:hidden">
                                    {props.shift
                                        ? t('Shift buka')
                                        : t('Belum buka')}
                                </span>
                                <span className="sm:hidden">
                                    {props.shift
                                        ? `${t('Shift buka')} · ${timeId(props.shift.opened_at)}`
                                        : t('Belum buka')}
                                </span>
                            </Link>
                        )}
                        {!online && (
                            <span
                                role="status"
                                aria-label="Offline"
                                className="flex h-7 items-center gap-1 rounded-full bg-danger-soft px-2.5 text-xs font-semibold text-danger"
                            >
                                <WifiOff className="size-3" />{' '}
                                <span className="hidden min-[400px]:inline">
                                    Offline
                                </span>
                            </span>
                        )}
                    </div>
                    <div className="ml-auto flex shrink-0 items-center justify-end gap-1">
                        {props.device_printers.length > 0 && (
                            <DevicePrinting
                                outletId={settings.outlet_id}
                                printers={props.device_printers}
                            />
                        )}
                        {props.offline.enabled && (
                            <OfflineSales
                                menu={props.menu}
                                outlet={props.offline.outlet}
                            />
                        )}
                        {can.confirm_qr && (
                            <Button
                                type="button"
                                variant={pendingCount ? 'default' : 'outline'}
                                size="sm"
                                className="relative h-11 gap-2"
                                onClick={() => setInbox(true)}
                                aria-label={`${t('Pesanan QR')}: ${pendingCount}`}
                            >
                                <QrCode />
                                <span className="hidden lg:inline">
                                    {t('Pesanan QR')}
                                </span>
                                {pendingCount > 0 && (
                                    <span className="absolute -top-1 -right-1 grid size-5 place-items-center rounded-full bg-red-600 text-[11px] text-white">
                                        {pendingCount}
                                    </span>
                                )}
                            </Button>
                        )}
                        <NotificationBell />
                        {can.mark_sold_out && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="hidden h-11 gap-2 sm:inline-flex"
                                onClick={() => setDialog({ kind: 'soldout' })}
                                aria-label={t('Stok & menu habis')}
                            >
                                <Ban />
                                <span className="hidden lg:inline">
                                    {t('Stok habis')}
                                </span>
                            </Button>
                        )}
                        <FloorPagesMenu />
                        <AccountMenu
                            muted={sound.prefs.muted}
                            onToggleSound={() => {
                                sound.unlock();
                                sound.setPrefs((p) => ({
                                    ...p,
                                    muted: !p.muted,
                                }));
                            }}
                            onHistory={() => setDialog({ kind: 'history' })}
                            onPrinter={() => setDialog({ kind: 'printer' })}
                            onSoldOut={
                                can.mark_sold_out
                                    ? () => setDialog({ kind: 'soldout' })
                                    : undefined
                            }
                        />
                    </div>
                </header>

                {can.handle_calls && (
                    <CallModal
                        call={activeCall}
                        more={Math.max(0, callQueue.length - 1)}
                        hasOrder={!!callTable?.order}
                        billAsked={!!callTable?.order?.bill_requested}
                        canBill={can.create_order}
                        onBill={() => {
                            if (!activeCall || !callTable?.order) {
                                return;
                            }

                            const id = activeCall.id;
                            const orderId = callTable.order.id;
                            selectTable(callTable);
                            void requestBillFor(orderId).then((ok) => {
                                if (ok) {
                                    void serviceCalls.done(id);
                                }
                            });
                        }}
                        onOpenTable={() => {
                            if (activeCall && callTable) {
                                laterCall(activeCall);
                                selectTable(callTable);
                            }
                        }}
                        onDone={() => {
                            if (activeCall) {
                                void serviceCalls.done(activeCall.id);
                            }
                        }}
                        onLater={() => activeCall && laterCall(activeCall)}
                    />
                )}

                {can.handle_calls && (
                    <CallsBar
                        calls={serviceCalls.calls}
                        onDone={(id) => void serviceCalls.done(id)}
                    />
                )}

                <IncomingBar
                    items={incoming}
                    onAck={(id) =>
                        setIncoming((list) => list.filter((i) => i.id !== id))
                    }
                    onView={(orderId) => {
                        void openExisting(orderId);
                        setView('menu');
                    }}
                />

                {sound.hintVisible && (
                    <div
                        role="status"
                        className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-40 flex items-center justify-between gap-2 rounded-xl bg-info-soft px-3 py-2 text-sm text-info shadow-lg md:bottom-3"
                    >
                        <span>
                            {t(
                                'Bunyi belum aktif. Ketuk tombol ini supaya bunyi nyala, layar tidak mati sendiri, dan notifikasi tetap muncul jika perangkat terkunci.',
                            )}
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            className="h-10"
                            onClick={() => {
                                sound.unlock();
                                sound.beep('order');
                            }}
                        >
                            {t('Aktifkan bunyi')}
                        </Button>
                        <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-10 shrink-0"
                            onClick={sound.dismissHint}
                        >
                            {t('Nanti')}
                        </Button>
                    </div>
                )}

                {!props.shift && can.pay && (
                    <div
                        role="alert"
                        className="flex items-center justify-between gap-2 bg-warning-soft px-3 py-2 text-sm font-medium text-warning"
                    >
                        <span>
                            {t('Buka shift untuk menerima pembayaran.')}
                        </span>
                        {can.open_shift ? (
                            <Button
                                type="button"
                                size="sm"
                                className="h-10"
                                onClick={() => setOpeningShift(true)}
                            >
                                {t('Buka shift')}
                            </Button>
                        ) : (
                            <span className="text-xs">
                                {t('Minta kasir atau manager membuka shift.')}
                            </span>
                        )}
                    </div>
                )}

                {state.ready_items.length > 0 && (
                    <div
                        className="flex gap-2 overflow-x-auto bg-success-soft px-3 py-1.5 text-xs text-success"
                        role="status"
                        aria-label={t('Item siap diantar')}
                    >
                        {state.ready_items.map((i) => (
                            <span
                                key={i.id}
                                className="shrink-0 rounded-full bg-card px-2.5 py-1 font-medium"
                            >
                                {i.table}: {i.qty}× {i.name}
                            </span>
                        ))}
                    </div>
                )}

                <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-4 p-3 min-[600px]:grid-cols-[minmax(0,1fr)_272px] min-[600px]:gap-3 min-[600px]:p-3 xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-4 xl:p-5 2xl:grid-cols-[minmax(0,1fr)_392px]">
                    <div className="flex min-h-0 min-w-0 flex-col gap-3">
                        <div
                            role="tablist"
                            className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 min-[600px]:hidden"
                        >
                            {(
                                [
                                    ['tables', t('Meja & order')],
                                    ['menu', t('Menu')],
                                ] as const
                            ).map(([id, label]) => (
                                <button
                                    key={id}
                                    role="tab"
                                    aria-selected={view === id}
                                    type="button"
                                    onClick={() => setView(id)}
                                    className={`flex h-10 items-center justify-center gap-1.5 rounded-[9px] text-sm font-semibold transition-colors ${view === id ? 'bg-card text-foreground shadow-sm' : 'text-secondary-foreground active:bg-card/60'}`}
                                >
                                    {label}
                                    {id === 'menu' && cartCount > 0 && (
                                        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
                                            {cartCount}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>

                        {view === 'tables' ? (
                            <div className="min-h-0 flex-1 overflow-y-auto">
                                <div className="mb-3 flex flex-wrap items-center gap-3 min-[600px]:mb-4">
                                    <h1 className="font-display text-[26px] font-semibold max-[599px]:sr-only">
                                        {t('Meja')}
                                    </h1>
                                    <div className="ml-auto flex flex-wrap gap-2 max-[599px]:grid max-[599px]:w-full max-[599px]:auto-cols-fr max-[599px]:grid-flow-col">
                                        {can.group_tables && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                className="h-[52px] rounded-xl px-5 text-[15px] font-semibold max-[599px]:h-16 max-[599px]:flex-col max-[599px]:gap-1 max-[599px]:px-1 max-[599px]:text-xs max-[599px]:leading-tight max-[599px]:whitespace-normal"
                                                onClick={() =>
                                                    setDialog({
                                                        kind: 'group-tables',
                                                    })
                                                }
                                            >
                                                {t('Gabung meja')}
                                            </Button>
                                        )}
                                        <Button
                                            type="button"
                                            variant="outline"
                                            className="h-[52px] rounded-xl px-5 text-[15px] font-semibold max-[599px]:h-16 max-[599px]:flex-col max-[599px]:gap-1 max-[599px]:px-1 max-[599px]:text-xs max-[599px]:leading-tight max-[599px]:whitespace-normal"
                                            onClick={() =>
                                                openTakeaway('dine_in')
                                            }
                                        >
                                            <UtensilsCrossed />{' '}
                                            {t('Dine-in bayar dulu')}
                                        </Button>
                                        <Button
                                            type="button"
                                            className="h-[52px] rounded-xl px-5 text-[15px] font-bold max-[599px]:h-16 max-[599px]:flex-col max-[599px]:gap-1 max-[599px]:px-1 max-[599px]:text-xs max-[599px]:leading-tight max-[599px]:whitespace-normal"
                                            onClick={() =>
                                                openTakeaway('takeaway')
                                            }
                                        >
                                            <ShoppingBag /> {t('Takeaway baru')}
                                        </Button>
                                    </div>
                                </div>
                                <div className="relative mb-3 min-[600px]:mb-4">
                                    <Search
                                        className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
                                        aria-hidden
                                    />
                                    <input
                                        type="search"
                                        enterKeyHint="search"
                                        autoCapitalize="off"
                                        autoCorrect="off"
                                        className="h-12 w-full rounded-[14px] border bg-card pr-10 pl-10 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 min-[600px]:h-[52px] sm:text-sm"
                                        placeholder={t(
                                            'Cari nama tamu / nomor meja',
                                        )}
                                        aria-label={t(
                                            'Cari nama tamu atau meja',
                                        )}
                                        value={tableQuery}
                                        onChange={(e) =>
                                            setTableQuery(e.target.value)
                                        }
                                        onKeyDown={(e) => {
                                            if (e.key === 'Escape') {
                                                setTableQuery('');
                                                e.currentTarget.blur();
                                            }
                                        }}
                                    />
                                    {tableQuery.trim() !== '' && (
                                        <button
                                            type="button"
                                            className="absolute top-1/2 right-2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                            aria-label={t('Hapus pencarian')}
                                            onClick={() => setTableQuery('')}
                                        >
                                            <X className="size-4" />
                                        </button>
                                    )}
                                </div>
                                {openTakeaways.length > 0 && (
                                    <div className="mb-4">
                                        <h2 className="mb-2 text-sm font-medium text-muted-foreground">
                                            {t('Order terbuka (tanpa meja)')}
                                        </h2>
                                        <div className="flex [scrollbar-width:none] gap-2 overflow-x-auto min-[600px]:flex-wrap">
                                            {openTakeaways.map((o) => (
                                                <Button
                                                    key={o.id}
                                                    type="button"
                                                    variant="outline"
                                                    className="h-14 shrink-0 flex-col items-start justify-center gap-0 px-3 text-left"
                                                    onClick={() =>
                                                        openExisting(o.id)
                                                    }
                                                >
                                                    <span className="font-semibold">
                                                        {o.customer_name ||
                                                            o.call_number ||
                                                            o.platform ||
                                                            o.number}
                                                    </span>
                                                    <span className="text-xs font-normal text-muted-foreground">
                                                        {o.type === 'dine_in'
                                                            ? t('Dine-in')
                                                            : o.type ===
                                                                'online'
                                                              ? 'Online'
                                                              : 'Takeaway'}
                                                        {since(o.created_at)
                                                            ? ` · ${since(o.created_at)}`
                                                            : ''}{' '}
                                                        ·{' '}
                                                        {rupiah(o.grand_total)}
                                                    </span>
                                                </Button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                <TableMap
                                    floor={state.floor}
                                    selectedId={ctx?.table?.id ?? null}
                                    onSelect={selectTable}
                                    query={tableQuery}
                                />
                            </div>
                        ) : (
                            <ProductGrid
                                menu={menu}
                                soldOut={soldOut}
                                inCart={cart.reduce<Record<number, number>>(
                                    (m, l) => {
                                        m[l.product.id] =
                                            (m[l.product.id] ?? 0) + l.qty;

                                        return m;
                                    },
                                    {},
                                )}
                                onPick={pick}
                            />
                        )}
                    </div>

                    <aside className="hidden min-h-0 min-[600px]:block">
                        {panel}
                    </aside>
                </main>

                {/* Phone: cart is a bottom sheet opened from a floating total button (PRD 6.1). */}
                {(ctx || cart.length > 0) && (
                    <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 min-[600px]:hidden">
                        <Button
                            type="button"
                            className={cn(
                                'h-14 w-full justify-between text-base shadow-lg transition-transform',
                                cartBump &&
                                    'scale-[1.02] ring-2 ring-primary/40',
                            )}
                            onClick={() => setSheet(true)}
                        >
                            <span>
                                {cartCount > 0 ? (
                                    `${cartCount} ${t('item baru')}`
                                ) : order ? (
                                    <span className="flex flex-col items-start leading-tight">
                                        <span>{title}</span>
                                        <span className="text-xs font-normal opacity-80">
                                            {order.number}
                                        </span>
                                    </span>
                                ) : (
                                    t('Pesanan')
                                )}
                            </span>
                            <span className="flex items-center gap-1 tabular-nums">
                                {rupiah(
                                    cartCount > 0
                                        ? cartTotal
                                        : (order?.grand_total ?? 0),
                                )}{' '}
                                <ChevronUp />
                            </span>
                        </Button>
                    </div>
                )}
                <Sheet open={sheet} onOpenChange={setSheet}>
                    <SheetContent
                        side="bottom"
                        className="h-[88dvh] rounded-t-2xl p-0 pt-5"
                        onOpenAutoFocus={(e) => e.preventDefault()}
                    >
                        <div
                            aria-hidden
                            className="absolute top-2 left-1/2 h-1 w-10 -translate-x-1/2 rounded-full bg-border"
                        />
                        <SheetHeader className="sr-only">
                            <SheetTitle>{t('Pesanan')}</SheetTitle>
                            <SheetDescription>{title}</SheetDescription>
                        </SheetHeader>
                        <div className="h-full min-h-0 [&_header]:pr-12 [&>section]:rounded-none [&>section]:border-0">
                            {panel}
                        </div>
                    </SheetContent>
                </Sheet>
            </div>

            <ModifierSheet
                product={picking}
                onClose={() => setPicking(null)}
                onAdd={addLine}
            />
            <QrInbox
                open={inbox}
                onClose={() => setInbox(false)}
                items={state.pending_qr}
                onChanged={() => {
                    void refresh();
                    if (order) void reloadOrder(order.id);
                }}
            />

            {order && dialog?.kind === 'dp' && (
                <DepositPicker
                    order={order}
                    onClose={() =>
                        setDialog({ kind: 'pay', bill: dialog.bill })
                    }
                    onChanged={(o) => {
                        apply(o);
                        setDialog({ kind: 'pay', bill: dialog.bill });
                    }}
                />
            )}

            {order && dialog?.kind === 'pay' && (
                <PaymentDialog
                    quickCash={settings.quick_cash}
                    order={order}
                    bill={
                        order.bills.find((b) => b.id === dialog.bill.id) ?? null
                    }
                    methods={paymentMethods}
                    shift={props.shift}
                    onSplit={() => setDialog({ kind: 'split' })}
                    onDeposit={() =>
                        setDialog({ kind: 'dp', bill: dialog.bill })
                    }
                    onDiscount={() =>
                        setDialog({ kind: 'discount', item: null })
                    }
                    onPartial={() => {
                        setDialog(null);
                        setPickOn(true);
                        setPickQty({});
                        setSheet(
                            window.matchMedia('(max-width: 599px)').matches,
                        );
                    }}
                    onClose={() => setDialog(null)}
                    onPaid={async (res, bill, opts) => {
                        apply(res.order);
                        const done = res.order.bills.find(
                            (b) => b.id === bill.id,
                        );
                        setDialog(null);

                        if (res.change > 0) {
                            toast.success(
                                `${t('Kembalian')} ${rupiah(res.change)}`,
                                { duration: 10000 },
                            );
                        }

                        if (done && opts.print) {
                            await showReceipt(done, false);
                        }

                        if (res.order.status === 'paid') {
                            setCtx(null);
                            setOrder(null);
                            setView('tables');
                        }
                    }}
                />
            )}
            {order && dialog?.kind === 'split' && (
                <SplitDialog
                    order={order}
                    canPayPartial={payPick.supported}
                    onPayPartial={() => {
                        setDialog(null);
                        setPickOn(true);
                        setPickQty({});
                        // phone: bring the order sheet back so items can be ticked
                        setSheet(
                            window.matchMedia('(max-width: 599px)').matches,
                        );
                    }}
                    onClose={() => setDialog(null)}
                    onDone={(o) => {
                        apply(o);
                        setDialog(null);
                    }}
                />
            )}
            {order && dialog?.kind === 'discount' && (
                <DiscountDialog
                    order={order}
                    item={dialog.item}
                    limit={settings.discount_limit_percent}
                    presets={props.discountPresets}
                    customAllowed={can.discount_custom}
                    onClose={() => setDialog(null)}
                    onDone={(o) => {
                        apply(o);
                        setDialog(null);
                    }}
                />
            )}
            {order && dialog?.kind === 'move' && (
                <MoveDialog
                    order={order}
                    floor={state.floor}
                    onClose={() => setDialog(null)}
                    onDone={(o, m) => {
                        apply(o, m);
                        setDialog(null);
                        void refresh();
                    }}
                />
            )}
            {dialog?.kind === 'group-tables' && (
                <GroupTablesDialog
                    floor={state.floor}
                    onClose={() => setDialog(null)}
                    onDone={(floor, message) => {
                        setState((s) => ({ ...s, floor }));
                        toast.success(message);
                        setDialog(null);
                    }}
                />
            )}

            {dialog?.kind === 'void-item' && (
                <ReasonDialog
                    title={`Batalkan ${dialog.item.name}`}
                    description={t(
                        'Item dibatalkan dan tercatat di laporan. Tes print butuh PIN manager.',
                    )}
                    confirmLabel="Batalkan"
                    destructive
                    quick={[
                        ...(can.void ? ['Tes print'] : []),
                        'Salah input',
                        'Pelanggan batal',
                        'Stok habis',
                        'Terlalu lama',
                    ]}
                    onClose={() => setDialog(null)}
                    onSubmit={async (reason) => {
                        const r = await guard(() =>
                            pin.run((p) =>
                                api<{ order: Order }>(
                                    'POST',
                                    `/pos/items/${dialog.item.id}/void`,
                                    { reason, pin: p },
                                ),
                            ),
                        );

                        if (r) {
                            apply(r.order, t('Item dibatalkan.'));
                            setDialog(null);
                        }
                    }}
                />
            )}
            {dialog?.kind === 'comp' && (
                <CompDialog
                    item={dialog.item}
                    onClose={() => setDialog(null)}
                    onSubmit={async (type, reason) => {
                        const r = await guard(() =>
                            pin.run((p) =>
                                api<{ order: Order }>(
                                    'POST',
                                    `/pos/items/${dialog.item.id}/comp`,
                                    { type, reason, pin: p },
                                ),
                            ),
                        );

                        if (r) {
                            apply(r.order, t('Item ditandai.'));
                            setDialog(null);
                        }
                    }}
                />
            )}
            {order && dialog?.kind === 'void-order' && (
                <ReasonDialog
                    title={`Batalkan ${order.number}`}
                    description={t(
                        'Order belum dibayar akan dibatalkan (tetap tercatat). Tes print butuh PIN manager.',
                    )}
                    confirmLabel={t('Batalkan order')}
                    destructive
                    quick={[
                        ...(can.void ? ['Tes print'] : []),
                        'Salah input',
                        'Pelanggan batal',
                        'Stok habis',
                        'Terlalu lama',
                    ]}
                    onClose={() => setDialog(null)}
                    onSubmit={async (reason) => {
                        const r = await guard(() =>
                            pin.run((p) =>
                                api<{ order: Order }>(
                                    'POST',
                                    `/pos/orders/${order.id}/void`,
                                    { reason, pin: p },
                                ),
                            ),
                        );

                        if (r) {
                            apply(r.order, t('Order dibatalkan.'));
                            setDialog(null);
                            setCtx(null);
                            setOrder(null);
                        }
                    }}
                />
            )}
            {order && dialog?.kind === 'refund' && (
                <RefundDialog
                    payment={dialog.payment}
                    onClose={() => setDialog(null)}
                    onDone={(o) => {
                        apply(o, t('Refund dicatat.'));
                        setDialog(null);
                    }}
                />
            )}
            {order && dialog?.kind === 'allocate' && (
                <AllocateDialog
                    order={order}
                    bill={dialog.bill}
                    onClose={() => setDialog(null)}
                    onDone={(o) => {
                        apply(o, t('Item dialokasikan.'));
                        setDialog(null);
                    }}
                />
            )}

            {dialog?.kind === 'receipt' && (
                <Modal
                    open
                    onClose={() => setDialog(null)}
                    title={t('Struk')}
                    description={dialog.note}
                >
                    <div className="overflow-hidden rounded-lg border">
                        <ReceiptView r={dialog.receipt} />
                    </div>
                    <div
                        className={`grid gap-2 ${settings.receipt_whatsapp || offerBillPrinter ? 'grid-cols-2' : 'grid-cols-1'}`}
                    >
                        <Button
                            type="button"
                            variant="outline"
                            className="h-12"
                            onClick={() =>
                                routing.receipt && dialog.billId
                                    ? void api<{ bridge_online: boolean }>(
                                          'POST',
                                          `/pos/bills/${dialog.billId}/print`,
                                      ).then((r) =>
                                          queuedToast(r.bridge_online),
                                      )
                                    : void printReceipt(dialog.receipt).then(
                                          (how) =>
                                              how === 'qz'
                                                  ? toast.success(
                                                        t(
                                                            'Struk dikirim ke printer.',
                                                        ),
                                                    )
                                                  : getPrinterPrefs().method !==
                                                        'qz' &&
                                                    toast.error(
                                                        t(
                                                            'Printer tidak terhubung. Cek pengaturan printer perangkat ini.',
                                                        ),
                                                    ),
                                      )
                            }
                        >
                            {offerBillPrinter
                                ? t('Cetak di perangkat ini')
                                : t('Cetak')}
                        </Button>
                        {offerBillPrinter && (
                            <Button
                                type="button"
                                className="h-12"
                                onClick={() =>
                                    void api(
                                        'POST',
                                        `/pos/orders/${dialog.prebillOrderId}/print-bill`,
                                        { bill_id: dialog.prebillBillId },
                                    ).then(() =>
                                        toast.success(
                                            t('Bill dikirim ke printer bill.'),
                                        ),
                                    )
                                }
                            >
                                {t('Cetak di printer bill')}
                            </Button>
                        )}
                        {settings.receipt_whatsapp && (
                            <Button
                                type="button"
                                variant="outline"
                                className="h-12"
                                onClick={() => {
                                    const text = encodeURIComponent(
                                        `${t('Struk')} ${dialog.receipt.order_number}: ${dialog.receipt.public_url}`,
                                    );
                                    const digits = (
                                        order?.customer_phone ?? ''
                                    ).replace(/\D/g, '');
                                    const wa =
                                        digits.length >= 9
                                            ? digits.replace(/^0/, '62')
                                            : '';
                                    window.open(
                                        wa
                                            ? `https://wa.me/${wa}?text=${text}`
                                            : `https://wa.me/?text=${text}`,
                                        '_blank',
                                    );
                                }}
                            >
                                WhatsApp
                            </Button>
                        )}
                    </div>
                </Modal>
            )}
            {dialog?.kind === 'history' && (
                <HistoryDialog
                    onClose={() => setDialog(null)}
                    onReceipt={(id) => void showReceipt({ id } as Bill, true)}
                    onOpen={(id) => void openExisting(id)}
                />
            )}
            {dialog?.kind === 'soldout' && (
                <SoldOutDialog
                    menu={menu}
                    onClose={() => setDialog(null)}
                    onChanged={() => {
                        void refresh();
                        router.reload({ only: ['menu'] });
                    }}
                />
            )}
            {dialog?.kind === 'printer' && (
                <PrinterDialog onClose={() => setDialog(null)} />
            )}
            {openingShift && !props.shift && (
                <OpenShiftDialog
                    suggested={props.suggestedOpening}
                    onClose={closeShiftPrompt}
                />
            )}
            {pin.dialog}
        </>
    );
}

function CompDialog({
    item,
    onClose,
    onSubmit,
}: {
    item: OrderItem;
    onClose: () => void;
    onSubmit: (
        type: 'complimentary' | 'staff_meal',
        reason: string,
    ) => Promise<void>;
}) {
    const [type, setType] = useState<'complimentary' | 'staff_meal'>(
        'complimentary',
    );

    return (
        <ReasonDialog
            title={`${t('Komplimen')} · ${item.name}`}
            description={t(
                'Nilai tidak masuk omzet. Butuh PIN manager untuk kasir.',
            )}
            confirmLabel={t('Tandai')}
            onClose={onClose}
            onSubmit={(reason) => onSubmit(type, reason)}
            extra={
                <Field label={t('Jenis')}>
                    <Select
                        value={type}
                        onChange={(e) => setType(e.target.value as typeof type)}
                    >
                        <option value="complimentary">{t('Komplimen')}</option>
                        <option value="staff_meal">{t('Staff meal')}</option>
                    </Select>
                </Field>
            }
        />
    );
}

function RefundDialog({
    payment,
    onClose,
    onDone,
}: {
    payment: Payment;
    onClose: () => void;
    onDone: (o: Order) => void;
}) {
    const max = payment.amount - payment.refunded_total;
    const [amount, setAmount] = useState<number | ''>(max);
    const key = useRef(uuid());

    return (
        <ReasonDialog
            title={`Refund ${payment.method}`}
            description={`${t('Maksimal')} ${rupiah(max)}`}
            confirmLabel="Refund"
            destructive
            onClose={onClose}
            extra={
                <Field label={t('Nominal refund')}>
                    <MoneyInput value={amount} onChange={setAmount} />
                </Field>
            }
            onSubmit={async (reason) => {
                try {
                    const res = await api<{ order: Order }>(
                        'POST',
                        `/pos/payments/${payment.id}/refund`,
                        { amount, reason, idempotency_key: key.current },
                    );
                    onDone(res.order);
                } catch (e) {
                    toast.error(
                        e instanceof ApiError ? e.message : t('Gagal.'),
                    );
                }
            }}
        />
    );
}

function AllocateDialog({
    order,
    bill,
    onClose,
    onDone,
}: {
    order: Order;
    bill: Bill;
    onClose: () => void;
    onDone: (o: Order) => void;
}) {
    const pool = order.bills.find((b) => b.is_unallocated);
    const items = order.rounds
        .flatMap((r) => r.items)
        .filter((i) => pool?.items.some((p) => p.order_item_id === i.id));
    const [qty, setQty] = useState<Record<number, number>>({});

    const submit = async () => {
        try {
            const res = await api<{ order: Order }>(
                'POST',
                `/pos/orders/${order.id}/allocate`,
                {
                    bill_id: bill.id,
                    items: Object.entries(qty)
                        .filter(([, q]) => q > 0)
                        .map(([id, q]) => ({
                            order_item_id: Number(id),
                            qty: q,
                        })),
                },
            );
            onDone(res.order);
        } catch (e) {
            toast.error(e instanceof ApiError ? e.message : t('Gagal.'));
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={`${t('Alokasi ke')} ${bill.label}`}
            description={t('Item yang belum dialokasikan')}
        >
            {items.map((i) => {
                const avail =
                    pool?.items.find((p) => p.order_item_id === i.id)?.qty ?? 0;

                return (
                    <div
                        key={i.id}
                        className="flex items-center justify-between gap-2 text-sm"
                    >
                        <span>
                            {i.name}{' '}
                            <span className="text-muted-foreground">
                                ({avail})
                            </span>
                        </span>
                        <Input
                            className="h-11 w-20 text-center"
                            type="number"
                            min={0}
                            max={avail}
                            value={qty[i.id] ?? 0}
                            onChange={(e) =>
                                setQty((q) => ({
                                    ...q,
                                    [i.id]: Math.max(
                                        0,
                                        Math.min(avail, Number(e.target.value)),
                                    ),
                                }))
                            }
                            aria-label={i.name}
                        />
                    </div>
                );
            })}
            <Button
                type="button"
                className="h-12"
                disabled={!Object.values(qty).some((q) => q > 0)}
                onClick={submit}
            >
                {t('Alokasikan')}
            </Button>
        </Modal>
    );
}

function PrinterDialog({ onClose }: { onClose: () => void }) {
    const [prefs, setPrefs] = useState<PrinterPrefs>(getPrinterPrefs());
    const [printers, setPrinters] = useState<string[]>([]);
    const [error, setError] = useState('');

    const detect = async () => {
        try {
            setPrinters(await listPrinters());
            setError('');
        } catch {
            setError(
                t(
                    'QZ Tray tidak terdeteksi. Pastikan QZ Tray berjalan di perangkat ini.',
                ),
            );
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            title={t('Printer perangkat ini')}
            description={t(
                'Pengaturan hanya berlaku di perangkat/browser ini.',
            )}
        >
            <Field label={t('Cara cetak')}>
                <Select
                    value={prefs.method}
                    onChange={(e) =>
                        setPrefs({
                            ...prefs,
                            method: e.target.value as PrinterPrefs['method'],
                            // Bluetooth / RawBT print straight to the printer, so the direct-print switch follows the choice.
                            enabled:
                                e.target.value === 'qz' ? prefs.enabled : true,
                        })
                    }
                >
                    <option value="bluetooth">
                        {t('Bluetooth langsung (printer BLE)')}
                    </option>
                    <option value="rawbt">
                        {t('Aplikasi RawBT (Android, printer Bluetooth biasa)')}
                    </option>
                    <option value="qz">{t('QZ Tray (komputer/laptop)')}</option>
                </Select>
            </Field>
            {prefs.method === 'bluetooth' && (
                <div className="grid gap-2 rounded-lg bg-muted p-3 text-sm">
                    {bluetoothSupported() ? (
                        <>
                            <p>
                                {t(
                                    'Nyalakan printer, lalu tekan Hubungkan dan pilih printer dari daftar.',
                                )}
                            </p>
                            <Button
                                type="button"
                                variant="outline"
                                className="h-11"
                                onClick={async () => {
                                    try {
                                        const name =
                                            await pairBluetoothPrinter();
                                        setError('');
                                        toast.success(
                                            `${t('Terhubung')}: ${name}`,
                                        );
                                    } catch (e) {
                                        setError(
                                            e instanceof Error
                                                ? e.message
                                                : t('Gagal menghubungkan.'),
                                        );
                                    }
                                }}
                            >
                                {bluetoothPrinterName()
                                    ? `${t('Terhubung')}: ${bluetoothPrinterName()} · ${t('ganti')}`
                                    : t('Hubungkan printer Bluetooth')}
                            </Button>
                        </>
                    ) : (
                        <p role="alert">
                            {t(
                                'Browser ini tidak mendukung Bluetooth langsung. Di iPhone pakai browser Bluefy; di Android pakai Chrome.',
                            )}
                        </p>
                    )}
                </div>
            )}
            {prefs.method === 'rawbt' && (
                <p className="rounded-lg bg-muted p-3 text-sm">
                    {t(
                        'Pasang aplikasi RawBT dari Play Store, pasangkan printer lewat Bluetooth Android, lalu pilih printer itu di RawBT. Struk dikirim otomatis ke RawBT.',
                    )}
                </p>
            )}
            {prefs.method === 'qz' && (
                <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={detect}
                >
                    {t('Cari printer (QZ Tray)')}
                </Button>
            )}
            {error && (
                <p className="text-sm text-destructive" role="alert">
                    {error}
                </p>
            )}
            {prefs.method === 'qz' && (
                <Field label="Printer">
                    <Select
                        value={prefs.printer}
                        onChange={(e) =>
                            setPrefs({ ...prefs, printer: e.target.value })
                        }
                    >
                        <option value="">{t('— pilih —')}</option>
                        {[
                            ...new Set(
                                [prefs.printer, ...printers].filter(Boolean),
                            ),
                        ].map((p) => (
                            <option key={p}>{p}</option>
                        ))}
                    </Select>
                </Field>
            )}
            <Field label={t('Lebar kertas')}>
                <Select
                    value={prefs.paper}
                    onChange={(e) =>
                        setPrefs({
                            ...prefs,
                            paper: Number(e.target.value) as 58 | 80,
                        })
                    }
                >
                    <option value={58}>58 mm</option>
                    <option value={80}>80 mm</option>
                </Select>
            </Field>
            <label
                className={`items-center gap-2 text-sm ${prefs.method === 'qz' ? 'flex' : 'hidden'}`}
            >
                <input
                    type="checkbox"
                    className="size-5"
                    checked={prefs.enabled}
                    onChange={(e) =>
                        setPrefs({ ...prefs, enabled: e.target.checked })
                    }
                />
                {t('Cetak langsung tanpa dialog browser')}
            </label>
            <label className="flex items-start gap-2 text-sm">
                <input
                    type="checkbox"
                    className="mt-0.5 size-5"
                    checked={prefs.auto}
                    onChange={(e) =>
                        setPrefs({ ...prefs, auto: e.target.checked })
                    }
                />
                <span>
                    {t('Cetak struk otomatis setelah bayar')}
                    <span className="block text-xs text-muted-foreground">
                        {t(
                            'Matikan kalau perangkat ini tidak punya printer: struk tetap tampil di layar dengan tombol Cetak, dan tidak ada jendela cetak yang terbuka sendiri.',
                        )}
                    </span>
                </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
                <input
                    type="checkbox"
                    className="mt-0.5 size-5"
                    checked={prefs.preview}
                    onChange={(e) =>
                        setPrefs({ ...prefs, preview: e.target.checked })
                    }
                />
                <span>
                    {t('Tampilkan struk di layar setelah bayar')}
                    <span className="block text-xs text-muted-foreground">
                        {t(
                            'Matikan agar struk langsung tercetak tanpa jendela pratinjau. Kalau gagal tercetak, struk tetap tampil.',
                        )}
                    </span>
                </span>
            </label>
            <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={async () => {
                    try {
                        await printTest(prefs);
                        setError('');
                    } catch (e) {
                        setError(
                            e instanceof Error
                                ? e.message
                                : t('Gagal mencetak.'),
                        );
                    }
                }}
            >
                {t('Cetak tes')}
            </Button>
            <Button
                type="button"
                className="h-12"
                onClick={() => {
                    savePrinterPrefs(prefs);
                    toast.success(t('Tersimpan.'));
                    onClose();
                }}
            >
                {t('Simpan')}
            </Button>
        </Modal>
    );
}
