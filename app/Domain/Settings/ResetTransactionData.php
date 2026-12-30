<?php

namespace App\Domain\Settings;

use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Clears chosen kinds of training data (sales, shifts, cash, purchases, journals, members, logs) and never touches what
 * was set up (menu, recipes, tables, users, roles, settings, suppliers, printers, accounts, assets).
 *
 * The lists are explicit and TRUNCATE runs without CASCADE, so a table that references a wiped one and is not wiped
 * with it makes PostgreSQL refuse and roll back instead of silently deleting setup data. "requires" mirrors those
 * foreign keys: wiping shifts also wipes what hangs off a shift.
 */
class ResetTransactionData
{
    /**
     * @var array<string, array{label: string, hint: string, tables: list<string>, count: string, requires: list<string>}>
     */
    public const GROUPS = [
        'sales' => [
            'label' => 'Penjualan',
            'hint' => 'Order, pembayaran, refund, bayar online QRIS, tiket cetak, panggilan meja. Nomor order mulai lagi dari awal.',
            'tables' => ['orders', 'order_items', 'order_rounds', 'order_charges', 'discounts', 'bills', 'bill_items', 'bill_charges', 'payments', 'refunds', 'online_payments', 'business_days', 'daily_counters', 'print_jobs', 'service_calls', 'receipt_exports', 'customer_points'],
            'count' => 'orders',
            'requires' => ['bookings'],
        ],
        'bookings' => [
            'label' => 'Booking',
            'hint' => 'Semua booking beserta pembayaran DP-nya, termasuk yang tanggalnya belum lewat. Ikut terhapus bila penjualan dihapus.',
            'tables' => ['bookings', 'booking_payments', 'event_bookings'],
            'count' => 'bookings',
            'requires' => [],
        ],
        'shifts' => [
            'label' => 'Shift & kas',
            'hint' => 'Shift, uang laci, kas masuk/keluar. Ikut menghapus penjualan, pengeluaran, dan pembelian karena semuanya tercatat di shift.',
            'tables' => ['shifts', 'cash_movements'],
            'count' => 'shifts',
            'requires' => ['sales', 'expenses', 'purchasing'],
        ],
        'expenses' => [
            'label' => 'Pengeluaran',
            'hint' => 'Catatan pengeluaran dan tagihan tetap yang sudah dibuat.',
            'tables' => ['expenses', 'fixed_expense_bills'],
            'count' => 'expenses',
            'requires' => [],
        ],
        'purchasing' => [
            'label' => 'Pembelian & stok',
            'hint' => 'Pembelian, gerak stok, stok opname, limbah. Stok bahan bisa ikut dikosongkan.',
            'tables' => ['purchases', 'purchase_items', 'stock_movements', 'stock_counts', 'stock_count_lines', 'waste_entries'],
            'count' => 'purchases',
            'requires' => [],
        ],
        'accounting' => [
            'label' => 'Akuntansi',
            'hint' => 'Jurnal, periode tutup buku, penyusutan aset. Aset yang sudah dikapitalisasi kembali ke belum dikapitalisasi. Sebaiknya dihapus bersama penjualan dan pengeluaran.',
            'tables' => ['journal_entries', 'journal_lines', 'periods', 'asset_depreciation_runs', 'asset_logs'],
            'count' => 'journal_entries',
            'requires' => [],
        ],
        'members' => [
            'label' => 'Data member',
            'hint' => 'Daftar member. Ikut menghapus penjualan karena order menyimpan member-nya. Bila member dipertahankan tapi penjualan dihapus, poin dan kunjungan mereka dinolkan.',
            'tables' => ['customers'],
            'count' => 'customers',
            'requires' => ['sales'],
        ],
        'attendance' => [
            'label' => 'Absensi',
            'hint' => 'Absen masuk/pulang, pengajuan, persetujuan shift panjang. Jadwal kerja tetap.',
            'tables' => ['attendances', 'attendance_requests', 'longshift_approvals'],
            'count' => 'attendances',
            'requires' => [],
        ],
        'logs' => [
            'label' => 'Log & notifikasi',
            'hint' => 'Jejak aktivitas, notifikasi, antrean pekerjaan. Setelah reset, jejak berisi satu baris pencatatan reset ini.',
            'tables' => ['activity_log', 'app_notifications', 'notification_reads', 'jobs', 'failed_jobs', 'job_batches'],
            'count' => 'activity_log',
            'requires' => [],
        ],
    ];

    public const CONFIRM_PHRASE = 'HAPUS DATA LATIHAN';

    public function __construct(private SettingsRepository $settings) {}

    public function locked(): bool
    {
        return (bool) $this->settings->get('security.reset_locked', false);
    }

    /** @return list<array{key: string, label: string, hint: string, count: int, requires: list<string>}> */
    public function groups(): array
    {
        $out = [];
        foreach (self::GROUPS as $key => $g) {
            $out[] = ['key' => $key, 'label' => $g['label'], 'hint' => $g['hint'], 'count' => DB::table($g['count'])->count(), 'requires' => $g['requires']];
        }

        return $out;
    }

    /**
     * The chosen groups plus every group they cannot be wiped without.
     *
     * @param  list<string>  $chosen
     * @return list<string>
     */
    public function expand(array $chosen): array
    {
        $all = array_values(array_intersect(array_keys(self::GROUPS), $chosen));
        for ($i = 0; $i < count($all); $i++) {
            foreach (self::GROUPS[$all[$i]]['requires'] as $need) {
                if (! in_array($need, $all, true)) {
                    $all[] = $need;
                }
            }
        }

        return $all;
    }

    /** @param  list<string>  $chosen */
    public function handle(User $actor, array $chosen, bool $resetStock, bool $lock): void
    {
        if (DB::getDriverName() !== 'pgsql') {
            throw new RuntimeException('Reset data hanya didukung di PostgreSQL.');
        }

        $groups = $this->expand($chosen);
        if ($groups === []) {
            throw new RuntimeException('Pilih minimal satu jenis data.');
        }
        $tables = array_merge(...array_map(fn (string $g) => self::GROUPS[$g]['tables'], $groups));
        $stock = $resetStock && in_array('purchasing', $groups, true);

        DB::transaction(function () use ($groups, $tables, $stock) {
            $assets = [];
            if (in_array('accounting', $groups, true)) {
                // Assets point at a journal, and PostgreSQL will not truncate a referenced table without its referrers, so
                // the assets are set aside and put back untouched except that they are "not yet capitalised" again.
                $assets = DB::table('assets')->get()->map(fn ($a) => array_merge((array) $a, ['capitalized_journal_id' => null]))->all();
                $tables[] = 'assets';
            }

            DB::statement('TRUNCATE TABLE '.implode(', ', array_map(fn (string $t) => '"'.$t.'"', $tables)).' RESTART IDENTITY');

            foreach (array_chunk($assets, 100) as $chunk) {
                DB::table('assets')->insert($chunk);
            }
            if ($assets !== []) {
                DB::statement("SELECT setval(pg_get_serial_sequence('assets', 'id'), (SELECT MAX(id) FROM assets))");
            }
            if (in_array('sales', $groups, true)) {
                DB::table('tables')->update(['status' => 'empty']);
                if (! in_array('members', $groups, true)) {
                    DB::table('customers')->update(['points' => 0, 'visits' => 0, 'total_spent' => 0, 'last_visit_at' => null]);
                }
            }
            if ($stock) {
                DB::table('ingredients')->update(['stock' => 0, 'avg_cost' => 0]);
            }
        });

        // Written after the wipe so, when the log was wiped, this is the first line of the new one.
        Audit::log('data.reset', null, ['by' => $actor->name, 'groups' => $groups, 'stock_zeroed' => $stock, 'locked' => $lock], $actor);
        if ($lock) {
            $this->settings->set('security.reset_locked', true);
        }
    }
}
