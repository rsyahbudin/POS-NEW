<?php

namespace App\Domain\Asset;

use App\Domain\Asset\Models\Asset;
use App\Domain\Settings\SettingsRepository;
use Carbon\CarbonInterface;
use Illuminate\Support\Carbon;
use Throwable;

/**
 * Category depreciation: always has masa manfaat + user-filled persen or nominal per period.
 * Settings key: `assets.category_lives`.
 */
final class AssetDepreciation
{
    public const SETTING_KEY = 'assets.category_lives';

    public const RATE_MODES = ['percent', 'nominal'];

    /**
     * Built-in: masa manfaat + persen/tahun setara garis lurus (100% / tahun).
     *
     * @var list<array{name: string, life_amount: int, life_unit: string, rate_mode: string, rate_amount: int}>
     */
    public const BUILTIN = [
        ['name' => 'Mesin kopi', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
        ['name' => 'Grinder', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
        ['name' => 'Peralatan dapur', 'life_amount' => 4, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 25],
        ['name' => 'Kulkas & freezer', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
        ['name' => 'Furnitur', 'life_amount' => 5, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 20],
        ['name' => 'Elektronik', 'life_amount' => 4, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 25],
        ['name' => 'Peralatan makan', 'life_amount' => 2, 'life_unit' => 'year', 'rate_mode' => 'percent', 'rate_amount' => 50],
    ];

    public const DEFAULT_LIFE_AMOUNT = 5;

    public const DEFAULT_LIFE_UNIT = 'year';

    public const DEFAULT_RATE_MODE = 'percent';

    public const DEFAULT_RATE_AMOUNT = 20;

    /** @deprecated */
    public const YEARS_BY_CATEGORY = [
        'Mesin kopi' => 5,
        'Grinder' => 5,
        'Peralatan dapur' => 4,
        'Kulkas & freezer' => 5,
        'Furnitur' => 5,
        'Elektronik' => 4,
        'Peralatan makan' => 2,
    ];

    public const DEFAULT_YEARS = self::DEFAULT_LIFE_AMOUNT;

    public const DEFAULT_AMOUNT = self::DEFAULT_LIFE_AMOUNT;

    public const MODES = self::RATE_MODES;

    /**
     * @return array{
     *     default: array{life_amount: int, life_unit: string, rate_mode: string, rate_amount: int},
     *     categories: list<array{name: string, life_amount: int, life_unit: string, rate_mode: string, rate_amount: int}>
     * }
     */
    public static function config(): array
    {
        $stored = null;
        try {
            if (function_exists('app')) {
                $stored = app(SettingsRepository::class)->get(self::SETTING_KEY);
            }
        } catch (Throwable) {
            $stored = null;
        }

        if (is_array($stored) && isset($stored['categories']) && is_array($stored['categories'])) {
            $default = self::normalizeRule($stored['default'] ?? null);
            $categories = [];
            foreach ($stored['categories'] as $row) {
                if (! is_array($row) || blank($row['name'] ?? null)) {
                    continue;
                }
                $rule = self::normalizeRule($row);
                $categories[] = ['name' => trim((string) $row['name']), ...$rule];
            }
            if ($categories !== []) {
                return ['default' => $default, 'categories' => $categories];
            }
        }

        return [
            'default' => [
                'life_amount' => self::DEFAULT_LIFE_AMOUNT,
                'life_unit' => self::DEFAULT_LIFE_UNIT,
                'rate_mode' => self::DEFAULT_RATE_MODE,
                'rate_amount' => self::DEFAULT_RATE_AMOUNT,
            ],
            'categories' => self::BUILTIN,
        ];
    }

    /** Persist a new category using default depreciation rules (idempotent). */
    public static function ensureCategory(string $name): void
    {
        $name = trim($name);
        if ($name === '') {
            return;
        }
        $cfg = self::config();
        $needle = mb_strtolower($name);
        foreach ($cfg['categories'] as $c) {
            if (mb_strtolower($c['name']) === $needle) {
                return;
            }
        }
        $cfg['categories'][] = ['name' => $name, ...$cfg['default']];
        try {
            app(SettingsRepository::class)->set(self::SETTING_KEY, $cfg);
        } catch (Throwable) {
            // ignore outside app
        }
    }

    /** @return list<string> */
    public static function categoryNames(): array
    {
        return collect(self::config()['categories'])->pluck('name')->values()->all();
    }

    /**
     * @return list<array{
     *     name: string,
     *     life_amount: int,
     *     life_unit: string,
     *     rate_mode: string,
     *     rate_amount: int,
     *     months: int,
     *     label: string,
     *     years: int
     * }>
     */
    public static function categoryDefaults(): array
    {
        return collect(self::config()['categories'])
            ->map(fn (array $c) => self::present($c['name'], $c))
            ->values()
            ->all();
    }

    /**
     * @return array{
     *     life_amount: int,
     *     life_unit: string,
     *     rate_mode: string,
     *     rate_amount: int,
     *     label: string
     * }
     */
    public static function defaultLife(): array
    {
        $d = self::config()['default'];

        return [...$d, 'label' => self::formatRule($d)];
    }

    /**
     * @return array{
     *     life_amount: int,
     *     life_unit: string,
     *     rate_mode: string,
     *     rate_amount: int,
     *     months: int,
     *     label: string
     * }
     */
    public static function lifeFor(?string $category): array
    {
        $cfg = self::config();
        $rule = $cfg['default'];
        if ($category !== null && trim($category) !== '') {
            $needle = mb_strtolower(trim($category));
            foreach ($cfg['categories'] as $c) {
                if (mb_strtolower($c['name']) === $needle) {
                    $rule = $c;
                    break;
                }
            }
        }
        $months = self::toMonths($rule['life_amount'], $rule['life_unit']);

        return [
            'life_amount' => $rule['life_amount'],
            'life_unit' => $rule['life_unit'],
            'rate_mode' => $rule['rate_mode'],
            'rate_amount' => $rule['rate_amount'],
            'months' => $months,
            'label' => self::formatRule($rule),
        ];
    }

    public static function usefulLifeYears(?string $category): int
    {
        $life = self::lifeFor($category);

        return $life['life_unit'] === 'year'
            ? $life['life_amount']
            : max(1, (int) ceil($life['months'] / 12));
    }

    public static function toMonths(int $amount, string $unit): int
    {
        return max(1, $unit === 'month' ? $amount : $amount * 12);
    }

    /** @param  array{life_amount: int, life_unit: string, rate_mode: string, rate_amount: int}  $rule */
    public static function formatRule(array $rule): string
    {
        $life = $rule['life_amount'].' '.($rule['life_unit'] === 'month' ? 'bulan' : 'tahun');
        $period = $rule['life_unit'] === 'month' ? 'bulan' : 'tahun';
        $rate = $rule['rate_mode'] === 'nominal'
            ? 'Rp '.number_format($rule['rate_amount'], 0, ',', '.').'/'.$period
            : $rule['rate_amount'].'%/'.$period;

        return $life.' · '.$rate;
    }

    public static function formatLife(int $amount, string $unit): string
    {
        return $amount.' '.($unit === 'month' ? 'bulan' : 'tahun');
    }

    public static function formatRate(string $mode, int $amount, string $unit): string
    {
        $period = $unit === 'month' ? 'bulan' : 'tahun';

        return $mode === 'nominal'
            ? 'Rp '.number_format($amount, 0, ',', '.').'/'.$period
            : $amount.'%/'.$period;
    }

    public static function acquisition(Asset $a): int
    {
        return (int) $a->quantity * (int) $a->purchase_price;
    }

    /**
     * @return array{
     *     acquisition: int,
     *     useful_life_years: int,
     *     useful_life_months: int,
     *     useful_life_label: string,
     *     months_elapsed: int,
     *     accumulated: int,
     *     book_value: int
     * }
     */
    public static function for(Asset $a, ?CarbonInterface $asOf = null): array
    {
        return self::compute(
            (int) $a->quantity,
            (int) $a->purchase_price,
            $a->category,
            $a->purchased_on,
            $asOf,
        );
    }

    /**
     * @return array{
     *     acquisition: int,
     *     useful_life_years: int,
     *     useful_life_months: int,
     *     useful_life_label: string,
     *     months_elapsed: int,
     *     accumulated: int,
     *     book_value: int
     * }
     */
    public static function compute(
        int $quantity,
        int $purchasePrice,
        ?string $category,
        ?CarbonInterface $purchasedOn,
        ?CarbonInterface $asOf = null,
    ): array {
        $cost = $quantity * $purchasePrice;
        $rule = self::lifeFor($category);
        $lifeMonths = $rule['months'];
        $asOf ??= Carbon::now();

        if ($cost <= 0 || $purchasedOn === null) {
            return [
                'acquisition' => $cost,
                'useful_life_years' => self::usefulLifeYears($category),
                'useful_life_months' => $lifeMonths,
                'useful_life_label' => $rule['label'],
                'months_elapsed' => 0,
                'accumulated' => 0,
                'book_value' => $cost,
            ];
        }

        $start = Carbon::instance($purchasedOn)->startOfDay();
        $end = Carbon::instance($asOf)->startOfDay();
        $elapsed = $end->lt($start) ? 0 : (int) $start->diffInMonths($end);
        $elapsed = max(0, $elapsed);

        if ($elapsed >= $lifeMonths) {
            $accumulated = $cost;
            $monthsShown = $lifeMonths;
        } else {
            $accumulated = self::accumulatedFromRate($cost, $rule, $elapsed);
            $monthsShown = $elapsed;
        }

        return [
            'acquisition' => $cost,
            'useful_life_years' => self::usefulLifeYears($category),
            'useful_life_months' => $lifeMonths,
            'useful_life_label' => $rule['label'],
            'months_elapsed' => $monthsShown,
            'accumulated' => $accumulated,
            'book_value' => $cost - $accumulated,
        ];
    }

    /**
     * Depreciation that accrues in a single calendar month (end-of-month vs prior month-end).
     *
     * @return array{acquisition: int, accumulated: int, incremental: int, book_value: int}
     */
    public static function forMonth(
        int $quantity,
        int $purchasePrice,
        ?string $category,
        ?CarbonInterface $purchasedOn,
        int $year,
        int $month,
    ): array {
        $asOf = Carbon::create($year, $month, 1)->endOfMonth()->startOfDay();
        $prev = $asOf->copy()->subMonthNoOverflow()->endOfMonth()->startOfDay();
        $end = self::compute($quantity, $purchasePrice, $category, $purchasedOn, $asOf);
        $start = self::compute($quantity, $purchasePrice, $category, $purchasedOn, $prev);

        return [
            'acquisition' => $end['acquisition'],
            'accumulated' => $end['accumulated'],
            'incremental' => max(0, $end['accumulated'] - $start['accumulated']),
            'book_value' => $end['book_value'],
        ];
    }

    /**
     * @param  array{life_amount: int, life_unit: string, rate_mode: string, rate_amount: int}  $rule
     * @return array{
     *     name: string,
     *     life_amount: int,
     *     life_unit: string,
     *     rate_mode: string,
     *     rate_amount: int,
     *     months: int,
     *     label: string,
     *     years: int
     * }
     */
    private static function present(string $name, array $rule): array
    {
        $months = self::toMonths($rule['life_amount'], $rule['life_unit']);

        return [
            'name' => $name,
            'life_amount' => $rule['life_amount'],
            'life_unit' => $rule['life_unit'],
            'rate_mode' => $rule['rate_mode'],
            'rate_amount' => $rule['rate_amount'],
            'months' => $months,
            'label' => self::formatRule($rule),
            'years' => $rule['life_unit'] === 'year' ? $rule['life_amount'] : max(1, (int) ceil($months / 12)),
        ];
    }

    /**
     * @param  array{life_unit: string, rate_mode: string, rate_amount: int}  $rule
     */
    private static function accumulatedFromRate(int $cost, array $rule, int $monthsElapsed): int
    {
        if ($monthsElapsed <= 0) {
            return 0;
        }

        $raw = $rule['rate_mode'] === 'nominal'
            ? (int) floor(($rule['life_unit'] === 'year' ? $rule['rate_amount'] / 12 : $rule['rate_amount']) * $monthsElapsed)
            : (int) floor($cost * $monthsElapsed * $rule['rate_amount'] / 100 / ($rule['life_unit'] === 'year' ? 12 : 1));

        return min($cost, max(0, $raw));
    }

    /**
     * Accepts new shape or migrates legacy mode/amount/unit rows.
     *
     * @param  array<string, mixed>|null  $row
     * @return array{life_amount: int, life_unit: string, rate_mode: string, rate_amount: int}
     */
    private static function normalizeRule(?array $row): array
    {
        $row ??= [];

        // New shape
        if (isset($row['life_amount']) || isset($row['rate_mode'], $row['rate_amount'])) {
            $lifeUnit = ($row['life_unit'] ?? self::DEFAULT_LIFE_UNIT) === 'month' ? 'month' : 'year';
            $lifeAmount = max(1, min(600, (int) ($row['life_amount'] ?? self::DEFAULT_LIFE_AMOUNT)));
            $rateMode = in_array($row['rate_mode'] ?? self::DEFAULT_RATE_MODE, self::RATE_MODES, true)
                ? (string) $row['rate_mode']
                : self::DEFAULT_RATE_MODE;
            $rateAmount = (int) ($row['rate_amount'] ?? self::DEFAULT_RATE_AMOUNT);
            $rateAmount = $rateMode === 'percent'
                ? max(1, min(100, $rateAmount))
                : max(1, min(999_999_999_999, $rateAmount));

            return [
                'life_amount' => $lifeAmount,
                'life_unit' => $lifeUnit,
                'rate_mode' => $rateMode,
                'rate_amount' => $rateAmount,
            ];
        }

        // Legacy: mode life | percent | nominal + amount + unit
        $unit = ($row['unit'] ?? self::DEFAULT_LIFE_UNIT) === 'month' ? 'month' : 'year';
        $amount = max(1, (int) ($row['amount'] ?? self::DEFAULT_LIFE_AMOUNT));
        $mode = (string) ($row['mode'] ?? 'life');

        return match ($mode) {
            'percent' => [
                'life_amount' => max(1, min(600, (int) ceil(100 / max(1, $amount) * ($unit === 'year' ? 1 : 1 / 12)))),
                'life_unit' => 'year',
                'rate_mode' => 'percent',
                'rate_amount' => max(1, min(100, $amount)),
            ],
            'nominal' => [
                'life_amount' => self::DEFAULT_LIFE_AMOUNT,
                'life_unit' => self::DEFAULT_LIFE_UNIT,
                'rate_mode' => 'nominal',
                'rate_amount' => max(1, $amount),
            ],
            default => [
                'life_amount' => max(1, min(600, $amount)),
                'life_unit' => $unit,
                'rate_mode' => 'percent',
                'rate_amount' => max(1, min(100, (int) round(100 / max(1, $unit === 'year' ? $amount : max(1, (int) ceil($amount / 12)))))),
            ],
        };
    }
}
