{{-- Share of a total as a ring with its legend. $slices: list of {name, note?, total}, at least two above zero. --}}
@php
    $colors = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac'];
    $rows = collect($slices)->filter(fn ($s) => $s['total'] > 0)->sortByDesc('total')->values();
    // more than five parts cannot be told apart, the smallest are summed
    if ($rows->count() > 5) {
        $rows = $rows->take(4)->push(['name' => 'Lainnya', 'total' => $rows->slice(4)->sum('total')]);
    }
    $sum = max(1, $rows->sum('total'));
    $point = fn (float $turn, int $r) => round(60 + $r * cos(2 * M_PI * $turn - M_PI / 2), 2).' '.round(60 + $r * sin(2 * M_PI * $turn - M_PI / 2), 2);
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120">';
    $from = 0.0;
    foreach ($rows as $i => $row) {
        $to = $from + $row['total'] / $sum;
        $large = $to - $from > 0.5 ? 1 : 0;
        $svg .= '<path d="M '.$point($from, 58).' A 58 58 0 '.$large.' 1 '.$point($to, 58).' L '.$point($to, 34).' A 34 34 0 '.$large.' 0 '.$point($from, 34).' Z" fill="'.$colors[$i].'" stroke="#ffffff" stroke-width="2"/>';
        $from = $to;
    }
    $svg .= '</svg>';
@endphp
<table class="donut"><tr>
    <td style="width:96px;"><img src="data:image/svg+xml;base64,{{ base64_encode($svg) }}" style="width:92px;height:92px;"></td>
    <td>
        <table>
            @foreach ($rows as $i => $row)
                <tr><td><span class="key" style="background:{{ $colors[$i] }};"></span>{{ $row['name'] }} <span class="muted">· {{ (int) round($row['total'] / $sum * 100) }}%{{ isset($row['note']) ? ' · '.$row['note'] : '' }}</span></td><td class="r">Rp{{ number_format($row['total'], 0, ',', '.') }}</td></tr>
            @endforeach
            <tr class="total"><td>Total</td><td class="r">Rp{{ number_format((int) $rows->sum('total'), 0, ',', '.') }}</td></tr>
        </table>
    </td>
</tr></table>
