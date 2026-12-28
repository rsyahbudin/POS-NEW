// Mirrors the server presenters (App\Http\Presenters). Hand-maintained.

export type ItemStatus =
    | 'pending'
    | 'new'
    | 'preparing'
    | 'ready'
    | 'voided'
    | 'rejected';

export type OrderItem = {
    id: number;
    name: string;
    qty: number;
    unit_price: number;
    line_total: number;
    modifiers: string[];
    note: string | null;
    status: ItemStatus;
    comp_type: 'complimentary' | 'staff_meal' | null;
    void_reason: string | null;
};

export type Round = {
    id: number;
    source: 'pos' | 'qr';
    status: 'pending' | 'confirmed' | 'rejected';
    customer_name: string | null;
    reject_reason: string | null;
    by: string | null;
    confirmed_by: string | null;
    created_at: string;
    items: OrderItem[];
};

export type Bill = {
    id: number;
    public_id: string;
    label: string | null;
    mode: 'item' | 'equal' | 'amount' | null;
    is_unallocated: boolean;
    subtotal: number;
    discount_total: number;
    charge_total: number;
    rounding: number;
    grand_total: number;
    paid_total: number;
    remaining: number;
    status: 'unpaid' | 'paid' | 'void';
    items: { order_item_id: number; qty: number; line_total: number }[];
};

export type Payment = {
    id: number;
    bill_id: number;
    method: string;
    method_type: 'cash' | 'qris' | 'transfer';
    amount: number;
    tendered: number;
    change: number;
    reference: string | null;
    refunded_total: number;
    by: string | null;
    created_at: string;
};

export type Order = {
    id: number;
    public_id: string;
    number: string;
    type: 'dine_in' | 'takeaway' | 'online';
    platform: string | null;
    status: 'open' | 'partially_paid' | 'paid' | 'cancelled' | 'refunded';
    status_label: string;
    table: { id: number; name: string; area: string | null } | null;
    customer_name: string | null;
    customer_phone: string | null;
    member: { id: number; name: string; phone: string; points: number } | null;
    points_redeemed: number;
    call_number: string | null;
    cashier: string | null;
    bill_requested_by: string | null;
    subtotal: number;
    discount_total: number;
    charge_total: number;
    rounding: number;
    grand_total: number;
    paid_total: number;
    /** Booking down payment not used against a bill yet. */
    deposit_left?: number;
    refunded_total: number;
    remaining: number;
    bill_requested: boolean;
    is_editable: boolean;
    rounds: Round[];
    charges: {
        name: string;
        rate: number;
        amount: number;
        is_inclusive: boolean;
    }[];
    discounts: {
        id: number;
        item_id: number | null;
        type: 'percent' | 'fixed' | 'promo';
        value: number;
        amount: number;
        reason: string;
    }[];
    bills: Bill[];
    payments: Payment[];
};

export type Modifier = {
    id: number;
    name: string;
    price_delta: number;
    is_default?: boolean;
    is_available: boolean;
};
export type ModifierGroup = {
    id: number;
    name: string;
    min: number;
    max: number;
    required: boolean;
    modifiers: Modifier[];
};
export type Variant = {
    id: number;
    name: string;
    price: number;
    is_available: boolean;
};

export type Product = {
    id: number;
    name: string;
    sku: string | null;
    description: string | null;
    price: number;
    image: string | null;
    is_available: boolean;
    is_favorite?: boolean;
    stock_qty: number | null;
    variants: Variant[];
    modifier_groups: ModifierGroup[];
    /** For a bundle: the menu items inside it and what the guest may still choose. */
    bundle?: import('@/lib/bundle').BundlePart[] | null;
};

export type Category = { id: number; name: string; products: Product[] };

export type DiscountPreset = {
    id: number;
    name: string;
    type: 'percent' | 'fixed';
    value: number;
    needs_pin: boolean;
    member_only?: boolean;
};

export type FloorTable = {
    id: number;
    public_id: string;
    name: string;
    capacity: number;
    status: 'empty' | 'occupied' | 'awaiting_payment';
    qr_enabled: boolean;
    calling?: boolean;
    /** Shared party id when meja digabung (boleh sebelum ada bill). */
    group_id?: string | null;
    /** Other table names in the same party. */
    grouped_with?: string[];
    /** today's booking on this table that has not reached the till yet */
    booking?: { name: string; pax: number } | null;
    order: {
        id: number;
        number: string;
        grand_total: number;
        bill_requested: boolean;
        opened_at: string | null;
        customer_name: string | null;
        /** Distinct guest names on this table (QR rounds + order name). */
        guest_names: string[];
        /** Items still on the order, how many of them are ready to serve, and QR rounds waiting for the cashier. */
        items: number;
        ready: number;
        pending_qr: number;
    } | null;
};

export type Floor = { id: number; name: string; tables: FloorTable[] }[];

export type PendingQr = Round & {
    order_id: number;
    table: string | null;
    table_id: number | null;
    /** Stations the items go to (Dapur, Bar...), for the notice. */
    stations?: string[];
};

export type PosState = {
    floor: Floor;
    pending_qr: PendingQr[];
    recent_qr: {
        id: number;
        order_id: number;
        table: string | null;
        customer_name: string | null;
        stations?: string[];
    }[];
    ready_items: {
        id: number;
        name: string;
        qty: number;
        table: string;
        order_id: number;
    }[];
    takeaway_orders: {
        id: number;
        number: string;
        type: string;
        call_number: string | null;
        platform: string | null;
        customer_name: string | null;
        created_at: string | null;
        grand_total: number;
        status: string;
    }[];
    sold_out: number[];
};

export type PaymentMethod = {
    id: number;
    name: string;
    type: 'cash' | 'qris' | 'transfer' | 'card' | 'online';
    fee_bp: number;
};

export type CartLine = {
    key: string;
    product: Product;
    variantId: number | null;
    modifierIds: number[];
    /** Choices made inside a bundle, one entry per menu item. */
    parts?: import('@/lib/bundle').BundlePayload;
    qty: number;
    note: string;
    unitPrice: number;
    label: string;
};

export type Receipt = {
    title?: string | null;
    copy: boolean;
    outlet: {
        name: string | null;
        address: string | null;
        npwp: string | null;
    };
    header: string | null;
    show_link: boolean;
    order_number: string;
    label: string | null;
    is_split: boolean;
    date: string;
    cashier: string | null;
    table: string | null;
    call_number: string | null;
    items: {
        name: string;
        qty: number;
        unit_price: number;
        line_total: number;
        modifiers: string[];
    }[];
    subtotal: number;
    discount_total: number;
    points_redeemed: { points: number; amount: number } | null;
    member: {
        name: string;
        earned: number | null;
        balance: number | null;
    } | null;
    charges: { name: string; amount: number; is_inclusive: boolean }[];
    rounding: number;
    grand_total: number;
    /** booking down payment still to be taken off, and what is then left to pay */
    deposit?: number;
    due?: number;
    payments: {
        method: string;
        amount: number;
        tendered: number;
        change: number;
    }[];
    change: number;
    footer: string | null;
    public_url: string;
};

export type ServiceCall = {
    id: number;
    table: string;
    table_id: number;
    reason: string;
    reason_label: string;
    repeats: number;
    at: string;
    rang_at: string;
};
