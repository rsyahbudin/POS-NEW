<?php

namespace App\Domain\Staffing;

/**
 * Plans one week (Monday first) per station. Pure: it reads nothing and writes nothing.
 *
 * The rules: everybody works Saturday and Sunday, days off fall on weekdays only, a person works as many days as their
 * contract says, each regular shift gets the wanted number of people, and the middle shift is used on weekday public
 * holidays only. People beyond the wanted number (their contract still gives them a day) are spread over the shifts.
 */
final class ScheduleGenerator
{
    /**
     * @param  list<string>  $days  seven dates, Monday first
     * @param  list<string>  $holidays  dates that are public holidays
     * @param  array<int, array{station: string, days: int}>  $people
     * @param  list<int>  $shifts  regular shift type ids, earliest first
     * @param  array<string, array{weekday: int, weekend: int, middle: int}>  $demand  people wanted per shift, per station
     * @param  array<int, array<string, list<int>>>  $fixed  days already decided: user => date => shift ids
     * @param  list<string>  $locked  dates that must not change (already over)
     * @return array{plan: array<int, array<string, int|null>>, short: list<array{date: string, shift_id: int, station: string, missing: int}>}
     */
    public static function make(array $days, array $holidays, array $people, array $shifts, ?int $middle, array $demand, array $fixed = [], array $locked = [], int $rotate = 0): array
    {
        $plan = [];
        $short = [];
        $stations = [];
        foreach ($people as $id => $person) {
            $stations[$person['station']][] = $id;
        }

        foreach ($demand as $station => $wanted) {
            $ids = $stations[$station] ?? [];
            $want = [];
            foreach ($days as $i => $date) {
                $weekend = $i >= 5;
                foreach ($shifts as $shift) {
                    $want[$date][$shift] = $wanted[$weekend ? 'weekend' : 'weekday'];
                }
                if (! $weekend && $middle !== null && $wanted['middle'] > 0 && in_array($date, $holidays, true)) {
                    $want[$date][$middle] = $wanted['middle'];
                }
            }

            $working = self::workingDays($days, $ids, $people, $want, $fixed, $locked, $rotate);

            $times = []; // how often each person had each shift this week
            $last = []; // position of the shift a person had the day before
            foreach ($days as $i => $date) {
                $have = array_fill_keys(array_keys($want[$date]), 0);
                $today = [];
                foreach ($ids as $id) {
                    foreach ($fixed[$id][$date] ?? [] as $shift) {
                        if (isset($have[$shift])) {
                            $have[$shift]++;
                        }
                        $times[$id][$shift] = ($times[$id][$shift] ?? 0) + 1;
                        $today[$id] = self::order($shift, $shifts);
                    }
                }
                $free = array_values(array_filter($ids, fn (int $id) => isset($working[$id][$date])));
                if (! in_array($date, $locked, true)) {
                    foreach ($ids as $id) {
                        if (! isset($fixed[$id][$date])) {
                            $plan[$id][$date] = null;
                        }
                    }
                }

                while ($free !== []) {
                    $shift = self::nextShift($want[$date], $have, $shifts, $i + $rotate);
                    $position = self::order($shift, $shifts);
                    $best = null;
                    $bestScore = null;
                    foreach ($free as $n => $id) {
                        // spread the shifts evenly, and avoid an early start right after a late finish
                        $score = [$times[$id][$shift] ?? 0, isset($last[$id]) && $last[$id] > $position ? 1 : 0, ($n + $i + $rotate) % max(1, count($free))];
                        if ($bestScore === null || $score < $bestScore) {
                            $best = $n;
                            $bestScore = $score;
                        }
                    }
                    $id = $free[$best];
                    array_splice($free, $best, 1);
                    $plan[$id][$date] = $shift;
                    $have[$shift]++;
                    $times[$id][$shift] = ($times[$id][$shift] ?? 0) + 1;
                    $today[$id] = $position;
                }
                $last = $today;

                if (in_array($date, $locked, true)) {
                    continue;
                }
                foreach ($want[$date] as $shift => $number) {
                    if ($have[$shift] < $number) {
                        $short[] = ['date' => $date, 'shift_id' => $shift, 'station' => $station, 'missing' => $number - $have[$shift]];
                    }
                }
            }
        }

        return ['plan' => $plan, 'short' => $short];
    }

    /**
     * Who works on which of the still open days: every open weekend day, then the weekdays that are shortest of people.
     *
     * @param  list<string>  $days
     * @param  list<int>  $ids
     * @param  array<int, array{station: string, days: int}>  $people
     * @param  array<string, array<int, int>>  $want
     * @param  array<int, array<string, list<int>>>  $fixed
     * @param  list<string>  $locked
     * @return array<int, array<string, true>>
     */
    private static function workingDays(array $days, array $ids, array $people, array $want, array $fixed, array $locked, int $rotate): array
    {
        $working = [];
        $present = array_fill_keys($days, 0);
        $left = [];
        $open = [];
        foreach ($ids as $id) {
            $left[$id] = $people[$id]['days'];
            foreach ($days as $i => $date) {
                if (isset($fixed[$id][$date])) {
                    $present[$date]++;
                    $left[$id]--;
                } elseif (! in_array($date, $locked, true)) {
                    if ($i >= 5) {
                        $working[$id][$date] = true;
                        $present[$date]++;
                        $left[$id]--;
                    } else {
                        $open[$id][$i] = $date;
                    }
                }
            }
        }

        // one day each per round, so nobody gets first pick of the whole week
        do {
            $gave = false;
            foreach ($ids as $n => $id) {
                if ($left[$id] <= 0 || empty($open[$id])) {
                    continue;
                }
                $best = null;
                $bestScore = null;
                foreach ($open[$id] as $i => $date) {
                    $score = [$present[$date] - array_sum($want[$date]), ((($i - 2 * $n - $rotate) % 5) + 5) % 5];
                    if ($bestScore === null || $score < $bestScore) {
                        $best = $i;
                        $bestScore = $score;
                    }
                }
                $date = $open[$id][(int) $best] ?? null;
                if ($date === null) {
                    continue;
                }
                unset($open[$id][$best]);
                $working[$id][$date] = true;
                $present[$date]++;
                $left[$id]--;
                $gave = true;
            }
        } while ($gave);

        return $working;
    }

    /**
     * The shift that needs the next person: the least filled one that is still short, otherwise (everything is covered)
     * the regular shift with the fewest extra people. The middle shift never takes extras.
     *
     * @param  array<int, int>  $want
     * @param  array<int, int>  $have
     * @param  list<int>  $shifts
     */
    private static function nextShift(array $want, array $have, array $shifts, int $rotate): int
    {
        $best = null;
        $bestScore = null;
        foreach ($want as $shift => $number) {
            if ($have[$shift] >= $number) {
                continue;
            }
            $score = [$have[$shift] / $number, self::order($shift, $shifts)];
            if ($bestScore === null || $score < $bestScore) {
                $best = $shift;
                $bestScore = $score;
            }
        }
        if ($best !== null) {
            return $best;
        }
        foreach ($shifts as $n => $shift) {
            $score = [$have[$shift] - $want[$shift], ($n + $rotate) % count($shifts)];
            if ($bestScore === null || $score < $bestScore) {
                $best = $shift;
                $bestScore = $score;
            }
        }

        return (int) $best;
    }

    /** @param  list<int>  $shifts */
    private static function order(int $shift, array $shifts): int
    {
        $at = array_search($shift, $shifts, true);

        // the middle shift sits between the first and the last one
        return $at === false ? 1 : $at * 2;
    }
}
