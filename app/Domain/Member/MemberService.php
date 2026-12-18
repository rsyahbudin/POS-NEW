<?php

namespace App\Domain\Member;

use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Ordering\Models\Order;
use App\Domain\Pricing\Actions\ApplyPromotionsAction;
use App\Domain\Pricing\Actions\RecalculateOrderAction;
use App\Domain\Pricing\Models\Discount;
use App\Domain\Settings\SettingsRepository;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Support\Facades\DB;

/**
 * Members: sign-up rules, linking a member to an order, and the points ledger.
 * Everything is switched by Pengaturan > Member; with the programme off nothing here changes an order.
 */
class MemberService
{
    /** Profile fields the owner can ask for, with their input kind. */
    /** SQL LIKE pattern of the reason redeem() writes on its discount line; reports use it to tell point redemptions from other discounts. */
    public const REDEEM_LIKE = 'Tukar % poin%';

    public const FIELDS = ['birth_date' => 'date', 'email' => 'email', 'instagram' => 'text', 'tiktok' => 'text', 'facebook' => 'text', 'gender' => 'gender', 'occupation' => 'text', 'address' => 'text', 'allergies' => 'text'];

    public function __construct(private SettingsRepository $settings) {}

    public function enabled(): bool
    {
        return (bool) $this->settings->get('member.enabled', false);
    }

    public function pointsEnabled(): bool
    {
        return $this->enabled() && (bool) $this->settings->get('member.points_enabled', false);
    }

    /** @return array<string, string> field => off | optional | required */
    public function fieldRules(): array
    {
        $out = [];
        foreach (array_keys(self::FIELDS) as $f) {
            $out[$f] = (string) $this->settings->get("member.field.{$f}", 'off');
        }

        return $out;
    }

    /**
     * What guest-facing screens need to draw the sign-up form and the rules.
     *
     * @return array<string, mixed>
     */
    public function publicConfig(): array
    {
        $mode = (string) $this->settings->get('member.eligibility', 'all');

        return [
            'enabled' => $this->enabled(),
            'qr_signup' => $this->enabled() && $mode !== 'staff_only' && (bool) $this->settings->get('member.qr_signup', true),
            'eligibility' => $mode,
            'min_spend' => (int) $this->settings->get('member.min_spend', 50000),
            'min_visits' => (int) $this->settings->get('member.min_visits', 3),
            'fields' => array_filter($this->fieldRules(), fn (string $r) => $r !== 'off'),
            'points_enabled' => $this->pointsEnabled(),
            'points_per' => max(1, (int) $this->settings->get('member.points_per_rupiah', 10000)),
            'point_value' => (int) $this->settings->get('member.point_value', 500),
            'min_redeem' => (int) $this->settings->get('member.min_redeem', 10),
        ];
    }

    /** Digits only, local form (0812…). Null when it cannot be a phone number. */
    public static function normalizePhone(?string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $raw) ?? '';
        if (str_starts_with($digits, '62')) {
            $digits = '0'.substr($digits, 2);
        } elseif ($digits !== '' && ! str_starts_with($digits, '0')) {
            $digits = '0'.$digits;
        }

        return strlen($digits) >= 9 && strlen($digits) <= 15 ? $digits : null;
    }

    public function find(int $outletId, ?string $phone): ?Customer
    {
        $phone = self::normalizePhone($phone);

        return $phone === null ? null : Customer::query()->where('outlet_id', $outletId)->where('phone', $phone)->first();
    }

    /**
     * May this guest join now? $orderTotal is the current order or cart value; staff registering skip the "staff only" rule.
     *
     * @return array{ok: bool, reason: string|null}
     */
    public function eligibility(int $outletId, ?string $phone, int $orderTotal, bool $byStaff): array
    {
        if (! $this->enabled()) {
            return ['ok' => false, 'reason' => 'Program member belum aktif.'];
        }
        $mode = (string) $this->settings->get('member.eligibility', 'all');
        if ($mode === 'staff_only' && ! $byStaff) {
            return ['ok' => false, 'reason' => 'Pendaftaran member lewat kasir.'];
        }
        if ($mode === 'min_spend') {
            $need = (int) $this->settings->get('member.min_spend', 50000);
            if ($orderTotal < $need) {
                return ['ok' => false, 'reason' => 'Belanja Rp '.number_format($need - $orderTotal, 0, ',', '.').' lagi untuk bisa jadi member.'];
            }
        }
        if ($mode === 'min_visits') {
            $need = (int) $this->settings->get('member.min_visits', 3);
            $norm = self::normalizePhone($phone);
            $have = $norm === null ? 0 : Order::query()->where('outlet_id', $outletId)->where('status', 'paid')->where('customer_phone', $norm)->count();
            if ($have < $need) {
                return ['ok' => false, 'reason' => "Member untuk pelanggan dengan minimal {$need} kunjungan (baru {$have})."];
            }
        }

        return ['ok' => true, 'reason' => null];
    }

    /**
     * Signs a guest up, or updates the profile of an existing member with the same phone.
     *
     * @param  array<string, mixed>  $data
     */
    public function register(int $outletId, array $data, string $source, ?User $actor = null): Customer
    {
        $phone = self::normalizePhone($data['phone'] ?? null) ?? throw new OrderException('Nomor HP tidak valid.');
        $name = trim((string) ($data['name'] ?? ''));
        if ($name === '') {
            throw new OrderException('Nama wajib diisi.');
        }

        $existing = Customer::query()->where('outlet_id', $outletId)->where('phone', $phone)->first();

        $profile = [];
        foreach ($this->fieldRules() as $field => $rule) {
            $value = trim((string) ($data[$field] ?? ''));
            if ($rule === 'required' && $value === '' && $source !== 'admin' && $existing === null) {
                throw new OrderException('Data wajib belum lengkap: '.$this->label($field).'.');
            }
            if ($rule === 'off' && $source !== 'admin') {
                continue;
            }
            $profile[$field] = $value === '' ? null : mb_substr($value, 0, 200);
        }
        if (($profile['birth_date'] ?? null) !== null && strtotime((string) $profile['birth_date']) === false) {
            throw new OrderException('Tanggal lahir tidak valid.');
        }
        if (($profile['email'] ?? null) !== null && filter_var($profile['email'], FILTER_VALIDATE_EMAIL) === false) {
            throw new OrderException('Email tidak valid.');
        }

        $attrs = ['name' => mb_substr($name, 0, 60), 'marketing_consent' => (bool) ($data['marketing_consent'] ?? false)] + $profile;
        if ($existing) {
            // A guest typing a known number must not overwrite the real owner's profile; only fill what is still empty.
            if ($source !== 'admin') {
                $attrs = array_filter($attrs, fn ($v, $k) => $k === 'marketing_consent' ? false : (($existing->{$k} ?? null) === null || $existing->{$k} === ''), ARRAY_FILTER_USE_BOTH);
            }
            $existing->update($attrs);
            $customer = $existing;
        } else {
            $customer = Customer::create($attrs + ['outlet_id' => $outletId, 'phone' => $phone, 'source' => $source, 'created_by' => $actor?->id]);
            Audit::log('member.registered', $customer, ['source' => $source], $actor);
        }

        return $customer;
    }

    private function label(string $field): string
    {
        return ['birth_date' => 'tanggal lahir', 'email' => 'email', 'instagram' => 'Instagram', 'tiktok' => 'TikTok', 'facebook' => 'Facebook', 'gender' => 'jenis kelamin', 'occupation' => 'pekerjaan', 'address' => 'alamat', 'allergies' => 'alergi'][$field] ?? $field;
    }

    /** Links a member to an order and lets member-only promos apply. */
    public function attach(Order $order, Customer $customer): void
    {
        DB::transaction(function () use ($order, $customer) {
            $order = Order::query()->lockForUpdate()->findOrFail($order->id);
            if ($order->customer_id !== null && $order->customer_id !== $customer->id) {
                throw new OrderException('Order ini sudah terhubung ke member lain.');
            }
            $order->update([
                'customer_id' => $customer->id,
                'customer_name' => filled($order->customer_name) ? $order->customer_name : $customer->name,
                'customer_phone' => $customer->phone,
            ]);
            if ($order->status->isEditable()) {
                app(ApplyPromotionsAction::class)->handle($order);
                app(RecalculateOrderAction::class)->handle($order);
            }
        });
    }

    /** Takes the member off an unpaid order: member-only promos and any redeemed points go back. */
    public function detach(Order $order): void
    {
        DB::transaction(function () use ($order) {
            $order = Order::query()->lockForUpdate()->findOrFail($order->id);
            if ($order->customer_id === null) {
                return;
            }
            $this->returnRedeemed($order, 'Member dilepas dari order');
            Discount::query()->where('order_id', $order->id)->whereNull('removed_at')->whereHas('promotion', fn ($q) => $q->where('member_only', true))->update(['removed_at' => now()]);
            $order->update(['customer_id' => null]);
            if ($order->status->isEditable()) {
                app(RecalculateOrderAction::class)->handle($order);
            }
        });
    }

    /** Points a bill of this size earns. */
    public function pointsFor(int $amount): int
    {
        $per = max(1, (int) $this->settings->get('member.points_per_rupiah', 10000));

        return intdiv(max(0, $amount), $per);
    }

    /** Called when an order is fully paid: counts the visit and awards points once. */
    public function onPaid(Order $order): void
    {
        if ($order->customer_id === null || ! $this->enabled()) {
            return;
        }
        DB::transaction(function () use ($order) {
            $customer = Customer::query()->lockForUpdate()->find($order->customer_id);
            if (! $customer || CustomerPoint::query()->where('order_id', $order->id)->where('type', 'earn')->exists()) {
                return;
            }
            $points = $this->pointsEnabled() ? $this->pointsFor((int) $order->grand_total) : 0;
            $customer->update([
                'visits' => $customer->visits + 1, 'total_spent' => $customer->total_spent + (int) $order->grand_total,
                'last_visit_at' => now(), 'points' => $customer->points + $points,
            ]);
            CustomerPoint::create(['outlet_id' => $order->outlet_id, 'customer_id' => $customer->id, 'order_id' => $order->id, 'type' => 'earn', 'points' => $points, 'note' => "Order {$order->number}"]);
        });
    }

    /** Pays part of an unpaid order with points: a fixed discount and a ledger line, both undone if the order is cancelled. */
    public function redeem(Order $order, int $points, User $actor): int
    {
        if (! $this->pointsEnabled()) {
            throw new OrderException('Poin belum diaktifkan.');
        }

        return DB::transaction(function () use ($order, $points, $actor) {
            $order = Order::query()->lockForUpdate()->findOrFail($order->id);
            $customer = $order->customer_id ? Customer::query()->lockForUpdate()->find($order->customer_id) : null;
            if (! $customer) {
                throw new OrderException('Pilih member untuk order ini dulu.');
            }
            if (! $order->status->isEditable()) {
                throw new OrderException('Order sudah dikunci.');
            }
            if ($order->points_redeemed > 0) {
                throw new OrderException('Poin sudah ditukar di order ini. Batalkan dulu untuk mengubah jumlahnya.');
            }
            $min = (int) $this->settings->get('member.min_redeem', 10);
            if ($points < $min) {
                throw new OrderException("Minimal tukar {$min} poin.");
            }
            if ($points > $customer->points) {
                throw new OrderException("Poin member hanya {$customer->points}.");
            }
            $value = $points * (int) $this->settings->get('member.point_value', 500);
            if ($value > (int) $order->grand_total) {
                throw new OrderException('Nilai poin melebihi total tagihan. Kurangi jumlah poin.');
            }

            Discount::create(['order_id' => $order->id, 'type' => 'fixed', 'value' => $value, 'reason' => "Tukar {$points} poin ({$customer->name})"]);
            $customer->update(['points' => $customer->points - $points]);
            CustomerPoint::create(['outlet_id' => $order->outlet_id, 'customer_id' => $customer->id, 'order_id' => $order->id, 'type' => 'redeem', 'points' => -$points, 'note' => "Order {$order->number}", 'created_by' => $actor->id]);
            $order->update(['points_redeemed' => $points]);
            app(RecalculateOrderAction::class)->handle($order);
            Audit::log('member.redeemed', $order, ['member' => $customer->id, 'points' => $points, 'value' => $value], $actor);

            return $value;
        });
    }

    /** Gives redeemed points back and removes their discount (order cancelled, or the member taken off). */
    public function returnRedeemed(Order $order, string $note): void
    {
        if ($order->points_redeemed <= 0 || $order->customer_id === null) {
            return;
        }
        $customer = Customer::query()->lockForUpdate()->find($order->customer_id);
        if ($customer) {
            $customer->update(['points' => $customer->points + $order->points_redeemed]);
            CustomerPoint::query()->where('order_id', $order->id)->where('type', 'redeem')->delete();
            CustomerPoint::create(['outlet_id' => $order->outlet_id, 'customer_id' => $customer->id, 'type' => 'reversal', 'points' => $order->points_redeemed, 'note' => "{$note} ({$order->number})"]);
        }
        Discount::query()->where('order_id', $order->id)->whereNull('removed_at')->where('reason', 'like', 'Tukar % poin%')->update(['removed_at' => now()]);
        $order->update(['points_redeemed' => 0]);
    }

    /** The cashier takes the points back off an unpaid order. */
    public function unredeem(Order $order): void
    {
        DB::transaction(function () use ($order) {
            $order = Order::query()->lockForUpdate()->findOrFail($order->id);
            $this->returnRedeemed($order, 'Penukaran dibatalkan');
            app(RecalculateOrderAction::class)->handle($order);
        });
    }

    /** A paid order was refunded: take back the points its money earned. */
    public function onRefund(Order $order, int $refundAmount): void
    {
        if ($order->customer_id === null || ! $this->pointsEnabled()) {
            return;
        }
        $take = min($this->pointsFor($refundAmount), (int) CustomerPoint::query()->where('order_id', $order->id)->where('type', 'earn')->value('points'));
        if ($take <= 0) {
            return;
        }
        $customer = Customer::query()->lockForUpdate()->find($order->customer_id);
        if ($customer) {
            $customer->update(['points' => max(0, $customer->points - $take)]);
            CustomerPoint::create(['outlet_id' => $order->outlet_id, 'customer_id' => $customer->id, 'order_id' => null, 'type' => 'reversal', 'points' => -$take, 'note' => "Refund order {$order->number}"]);
        }
    }

    /** Manual correction by a manager, always with a reason. */
    public function adjust(Customer $customer, int $points, string $note, User $actor): void
    {
        if ($points === 0 || trim($note) === '') {
            throw new OrderException('Isi jumlah poin dan alasannya.');
        }
        DB::transaction(function () use ($customer, $points, $note, $actor) {
            $customer = Customer::query()->lockForUpdate()->findOrFail($customer->id);
            if ($customer->points + $points < 0) {
                throw new OrderException('Poin tidak boleh kurang dari 0.');
            }
            $customer->update(['points' => $customer->points + $points]);
            CustomerPoint::create(['outlet_id' => $customer->outlet_id, 'customer_id' => $customer->id, 'type' => 'adjust', 'points' => $points, 'note' => mb_substr($note, 0, 200), 'created_by' => $actor->id]);
            Audit::log('member.points_adjusted', $customer, ['points' => $points, 'note' => $note], $actor);
        });
    }
}
