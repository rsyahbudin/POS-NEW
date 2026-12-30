<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Spatie\Permission\PermissionRegistrar;

/** Permission matrix from PRD section 3. "PIN manager" cases are not granted to cashier on purpose. */
class RolesAndPermissionsSeeder extends Seeder
{
    public const ALL = [
        'create-order', 'receive-payment', 'discount-within-limit', 'discount-custom', 'discount-over-limit', 'void', 'refund',
        'write-shift-notes', 'open-close-shift', 'manage-shifts-any', 'update-kitchen-status', 'input-expense',
        'view-sales-reports', 'view-own-shift-recap', 'view-accounting', 'manage-accounting',
        'cancel-order', 'use-print-station', 'view-kitchen-report', 'view-margin-report', 'manage-printers', 'reprint-receipt', 'reprint-ticket',
        'view-stock', 'count-stock', 'view-assets', 'manage-assets', 'import-data', 'record-purchase', 'pay-purchase-from-drawer', 'view-activity-log', 'manage-suppliers', 'record-waste', 'view-waste-report', 'view-purchase-report', 'manage-online-payments', 'export-receipts', 'mark-sold-out', 'view-today-summary', 'reopen-shift', 'handle-calls', 'view-cash-ledger', 'manage-fixed-expenses', 'view-schedule', 'manage-schedule', 'generate-schedule', 'manage-attendance', 'use-attendance-kiosk', 'view-own-attendance', 'clock-own-attendance', 'approve-longshift', 'approve-attendance',
        'manage-menu', 'manage-bundles', 'manage-inventory', 'stock-all-stations', 'manage-pricing', 'manage-discount-presets', 'manage-users', 'manage-settings', 'manage-tables', 'manage-roles',
        'view-members', 'manage-members', 'serve-members', 'sell-offline', 'view-staff-pins', 'reset-data', 'manage-bookings', 'manage-event-bookings', 'view-bookings', 'record-dp', 'seat-bookings', 'view-feedback',
    ];

    public const ROLES = [
        'manager' => [
            'create-order', 'receive-payment', 'discount-within-limit', 'discount-custom', 'discount-over-limit', 'void', 'refund',
            'write-shift-notes', 'open-close-shift', 'manage-shifts-any', 'update-kitchen-status', 'input-expense',
            'view-sales-reports', 'view-own-shift-recap', 'view-accounting', 'manage-menu', 'manage-bundles', 'manage-inventory', 'stock-all-stations', 'manage-tables',
            'cancel-order', 'use-print-station', 'view-kitchen-report', 'view-margin-report', 'reprint-receipt', 'reprint-ticket',
            'view-stock', 'count-stock', 'view-assets', 'manage-assets', 'import-data', 'record-purchase', 'pay-purchase-from-drawer', 'view-activity-log', 'manage-suppliers', 'record-waste', 'view-waste-report', 'view-purchase-report', 'manage-online-payments', 'export-receipts', 'mark-sold-out', 'view-today-summary', 'reopen-shift', 'handle-calls', 'view-cash-ledger', 'manage-fixed-expenses', 'view-schedule', 'manage-schedule', 'generate-schedule', 'manage-attendance', 'use-attendance-kiosk', 'view-own-attendance', 'clock-own-attendance',
            'view-members', 'manage-members', 'serve-members', 'sell-offline', 'manage-bookings', 'manage-event-bookings', 'view-bookings', 'record-dp', 'seat-bookings', 'view-feedback',
        ],
        'cashier' => ['write-shift-notes', 'view-bookings', 'record-dp', 'seat-bookings', 'serve-members', 'sell-offline', 'reprint-receipt', 'reprint-ticket', 'handle-calls', 'use-attendance-kiosk', 'view-own-attendance', 'clock-own-attendance', 'view-schedule', 'reopen-shift', 'view-today-summary', 'create-order', 'receive-payment', 'discount-within-limit', 'open-close-shift', 'update-kitchen-status', 'view-own-shift-recap', 'cancel-order', 'use-print-station', 'view-stock', 'count-stock', 'view-assets', 'record-purchase', 'pay-purchase-from-drawer'],
        'waiter' => ['write-shift-notes', 'view-bookings', 'seat-bookings', 'reprint-receipt', 'reprint-ticket', 'handle-calls', 'view-schedule', 'view-own-attendance', 'clock-own-attendance', 'view-today-summary', 'create-order', 'cancel-order', 'use-print-station', 'view-stock', 'count-stock', 'view-assets'],
        'mod' => [
            'write-shift-notes',
            'view-bookings',
            'serve-members', 'sell-offline',
            'reprint-receipt', 'reprint-ticket', 'handle-calls', 'view-today-summary', 'create-order', 'receive-payment', 'discount-within-limit', 'discount-custom', 'void', 'cancel-order',
            'open-close-shift', 'manage-shifts-any', 'reopen-shift', 'update-kitchen-status', 'input-expense', 'use-print-station',
            'view-stock', 'count-stock', 'view-assets', 'view-schedule', 'manage-schedule', 'generate-schedule', 'approve-longshift', 'approve-attendance', 'use-attendance-kiosk', 'view-own-attendance', 'clock-own-attendance', 'enroll-faces',
        ],
        'kitchen' => ['write-shift-notes', 'view-bookings', 'handle-calls', 'view-schedule', 'view-own-attendance', 'clock-own-attendance', 'view-today-summary', 'update-kitchen-status', 'use-print-station', 'view-stock', 'count-stock', 'view-assets'],
    ];

    public function run(): void
    {
        app(PermissionRegistrar::class)->forgetCachedPermissions();

        foreach (self::ALL as $name) {
            Permission::findOrCreate($name, 'web');
        }

        // Owner always holds everything. Other roles get defaults only when first created,
        // so permissions edited in the app (Peran & Akses) survive a re-seed.
        Role::findOrCreate('owner', 'web')->syncPermissions(self::ALL);
        foreach (self::ROLES as $role => $permissions) {
            $model = Role::findOrCreate($role, 'web');
            if ($model->wasRecentlyCreated) {
                $model->syncPermissions($permissions);
                $model->forceFill(['allow_pin_login' => in_array($role, ['cashier', 'waiter', 'kitchen', 'mod'], true), 'shell' => in_array($role, ['cashier', 'waiter', 'kitchen', 'mod'], true) ? 'floor' : null])->save();
            }
        }
    }
}
