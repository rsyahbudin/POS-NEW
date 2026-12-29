<?php

namespace App\Domain\Booking;

use App\Domain\Booking\Models\Booking;
use App\Domain\Booking\Models\BookingDay;
use App\Domain\Settings\SettingsRepository;
use Carbon\CarbonImmutable;

/** Everything the owner or the booking team can change about bookings, edited on the Booking page. Off by default. */
class BookingConfig
{
    public const DEFAULT_RULES = <<<'TXT'
1 orang memesan 1 paket.
DP minimal 50% atau langsung lunas.
Booking ditutup pukul 15.00 pada hari kedatangan.
Perubahan menu setelah jam tutup harus lewat tim kami.
DP hangus bila batal setelah jam tutup booking atau tidak datang.
Pindah area hanya bisa dikonfirmasi oleh tim kami.
Menu di luar paket diproses setelah semua menu paket selesai disajikan.
TXT;

    private const DEFAULTS = [
        'enabled' => false,
        'start_date' => null,
        'end_date' => null,
        'cutoff_time' => '15:00',
        'print_time' => '14:30',
        'dp_percent' => 50,
        'package_categories' => [],
        'addon_categories' => [],
        'rules' => self::DEFAULT_RULES,
        'transfer_info' => '',
        // headline of the public page; empty = "Booking bukber di <outlet>"
        'headline' => '',
        // on: a guest cannot book fewer packages than people; off: they are only warned
        'strict_package' => false,
        // ambience photos on the public page, paths on the public disk
        'photos' => [],
    ];

    public function __construct(private SettingsRepository $settings) {}

    /** @return array{enabled: bool, start_date: string|null, end_date: string|null, cutoff_time: string, print_time: string, dp_percent: int, package_categories: list<int>, addon_categories: list<int>, rules: string, transfer_info: string, headline: string, strict_package: bool, photos: list<string>} */
    public function all(): array
    {
        $out = [];
        foreach (self::DEFAULTS as $key => $default) {
            $out[$key] = $this->settings->get("booking.{$key}", $default) ?? $default;
        }

        /** @var array{enabled: bool, start_date: string|null, end_date: string|null, cutoff_time: string, print_time: string, dp_percent: int, package_categories: list<int>, addon_categories: list<int>, rules: string, transfer_info: string, headline: string, strict_package: bool, photos: list<string>} $out */
        return $out;
    }

    /** @param  array<string, mixed>  $values */
    public function save(array $values): void
    {
        foreach (array_intersect_key($values, self::DEFAULTS) as $key => $value) {
            $this->settings->set("booking.{$key}", $value);
        }
    }

    /** The Ramadan pages only show while bookings are open or somebody is still coming. */
    public function inSeason(int $outletId): bool
    {
        return $this->all()['enabled'] || Booking::query()->where('outlet_id', $outletId)->where('kind', 'ramadan')
            ->where('status', '!=', 'cancelled')->whereDate('date', '>=', now()->toDateString())->exists();
    }

    public function cutoff(int $outletId, string $date): CarbonImmutable
    {
        $day = BookingDay::query()->where('outlet_id', $outletId)->whereDate('date', $date)->first();

        return CarbonImmutable::parse($date.' '.($day->cutoff_time ?? $this->all()['cutoff_time']));
    }

    /** Why a guest cannot book (or change) this date any more, or null when they can. */
    public function closedReason(int $outletId, string $date): ?string
    {
        $c = $this->all();
        if (! $c['enabled']) {
            return 'Booking belum dibuka.';
        }
        if (($c['start_date'] && $date < $c['start_date']) || ($c['end_date'] && $date > $c['end_date'])) {
            return 'Tanggal ini di luar periode booking.';
        }
        if (BookingDay::query()->where('outlet_id', $outletId)->whereDate('date', $date)->where('closed', true)->exists()) {
            return 'Booking untuk tanggal ini sudah penuh.';
        }
        if (CarbonImmutable::now()->greaterThanOrEqualTo($this->cutoff($outletId, $date))) {
            return 'Booking untuk tanggal ini sudah ditutup.';
        }

        return null;
    }
}
