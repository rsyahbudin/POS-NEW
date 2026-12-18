<?php

namespace App\Domain\Printing;

/**
 * Fake receipt / bill / kitchen payloads for "Cetak tes" — no order, no sales, no void.
 * Layout matches what PrintDispatcher sends so each printer role can be checked safely.
 */
class PrintSamples
{
    /** @return array<string, mixed> */
    public static function payload(string $role, string $printerName, ?string $station = null): array
    {
        return match ($role) {
            'ticket' => self::ticket($printerName, $station),
            'bill' => self::bill($printerName),
            'receipt' => self::receipt($printerName),
            default => self::receipt($printerName),
        };
    }

    /** @return array<string, mixed> */
    private static function ticket(string $printerName, ?string $station): array
    {
        $where = $station ? "Station {$station}" : 'Semua station';

        return [
            'label' => "TES · {$where}",
            'number' => 'TES-001',
            'time' => now()->setTimezone('Asia/Jakarta')->format('H:i'),
            'type' => 'Dine-in',
            'customer' => 'Tes cetak',
            'source' => 'POS',
            'by' => $printerName,
            'batch' => 1,
            'reprint' => false,
            'items' => [
                [
                    'qty' => 1,
                    'name' => 'Menu contoh (tes)',
                    'modifiers' => ['Level pedas'],
                    'note' => 'Ini slip tes — jangan dimasak',
                    'bundle' => null,
                ],
                [
                    'qty' => 2,
                    'name' => 'Minuman contoh',
                    'modifiers' => [],
                    'note' => null,
                    'bundle' => null,
                ],
            ],
        ];
    }

    /** @return array<string, mixed> */
    private static function bill(string $printerName): array
    {
        return self::moneySlip($printerName, 'TAGIHAN TES', paid: false);
    }

    /** @return array<string, mixed> */
    private static function receipt(string $printerName): array
    {
        return self::moneySlip($printerName, null, paid: true);
    }

    /** @return array<string, mixed> */
    private static function moneySlip(string $printerName, ?string $title, bool $paid): array
    {
        return [
            'title' => $title,
            'copy' => false,
            'outlet' => [
                'name' => 'Tes cetak',
                'address' => $printerName,
                'npwp' => null,
            ],
            'header' => 'SLIP TES — bukan transaksi nyata',
            'show_link' => false,
            'order_number' => 'TES-001',
            'label' => 'Meja tes',
            'is_split' => false,
            'date' => now()->setTimezone('Asia/Jakarta')->format('d/m/Y H:i'),
            'cashier' => 'Tes',
            'table' => 'Meja tes',
            'call_number' => null,
            'items' => [
                [
                    'name' => 'Menu contoh',
                    'qty' => 1,
                    'unit_price' => 25000,
                    'line_total' => 25000,
                    'modifiers' => ['Opsi contoh'],
                ],
                [
                    'name' => 'Minuman contoh',
                    'qty' => 2,
                    'unit_price' => 15000,
                    'line_total' => 30000,
                    'modifiers' => [],
                ],
            ],
            'subtotal' => 55000,
            'discount_total' => 0,
            'points_redeemed' => null,
            'member' => null,
            'charges' => [],
            'rounding' => 0,
            'grand_total' => 55000,
            'payments' => $paid
                ? [['method' => 'Cash', 'amount' => 55000, 'tendered' => 55000, 'change' => 0]]
                : [],
            'change' => 0,
            'footer' => 'Abaikan slip ini',
            'public_url' => '',
        ];
    }
}
