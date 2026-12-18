import type { TicketData } from '@/lib/escpos';
import type { Receipt } from '@/types/pos';

/** Sample kitchen ticket — no real order. */
export function sampleTicket(
    printerName: string,
    station: string | null,
): TicketData {
    const where = station ? `Station ${station}` : 'Semua station';

    return {
        label: `TES · ${where}`,
        number: 'TES-001',
        time: new Date().toLocaleTimeString('id-ID', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }),
        type: 'Dine-in',
        customer: 'Tes cetak',
        source: 'POS',
        by: printerName,
        batch: 1,
        reprint: false,
        items: [
            {
                qty: 1,
                name: 'Menu contoh (tes)',
                modifiers: ['Level pedas'],
                note: 'Ini slip tes — jangan dimasak',
                bundle: null,
            },
            {
                qty: 2,
                name: 'Minuman contoh',
                modifiers: [],
                note: null,
                bundle: null,
            },
        ],
    };
}

/** Sample bill (pre-check) or paid receipt. */
export function sampleReceipt(
    printerName: string,
    kind: 'bill' | 'receipt',
): Receipt {
    return {
        title: kind === 'bill' ? 'TAGIHAN TES' : null,
        copy: false,
        outlet: {
            name: 'Tes cetak',
            address: printerName,
            npwp: null,
        },
        header: 'SLIP TES — bukan transaksi nyata',
        show_link: false,
        order_number: 'TES-001',
        label: 'Meja tes',
        is_split: false,
        date: new Date().toLocaleString('id-ID'),
        cashier: 'Tes',
        table: 'Meja tes',
        call_number: null,
        items: [
            {
                name: 'Menu contoh',
                qty: 1,
                unit_price: 25000,
                line_total: 25000,
                modifiers: ['Opsi contoh'],
            },
            {
                name: 'Minuman contoh',
                qty: 2,
                unit_price: 15000,
                line_total: 30000,
                modifiers: [],
            },
        ],
        subtotal: 55000,
        discount_total: 0,
        points_redeemed: null,
        member: null,
        charges: [],
        rounding: 0,
        grand_total: 55000,
        payments:
            kind === 'receipt'
                ? [
                      {
                          method: 'Cash',
                          amount: 55000,
                          tendered: 55000,
                          change: 0,
                      },
                  ]
                : [],
        change: 0,
        footer: 'Abaikan slip ini',
        public_url: '',
    };
}
