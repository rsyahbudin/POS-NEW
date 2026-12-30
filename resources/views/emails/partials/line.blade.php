{{-- Line chart as an SVG image: dompdf runs no scripts and draws SVG text unreliably, so the figures are a table below,
     one cell under each point. $columns: list of {label, sub?, values: list<int>}; a second value is the earlier period. --}}
@php
    $n = count($columns);
    $series = count($columns[0]['values']);
    $max = max(1, max(array_map(fn ($c) => max($c['values']), $columns)));
    [$w, $h, $pad] = [720, 120, 8];
    $x = fn (int $i) => round(($i + 0.5) * $w / $n, 1);
    $y = fn (int $v) => round($h - $pad - max(0, $v) / $max * ($h - 2 * $pad), 1);
    $path = fn (int $s) => implode(' ', array_map(fn ($i) => $x($i).','.$y($columns[$i]['values'][$s]), array_keys($columns)));
    $svg = '<svg xmlns="http://www.w3.org/2000/svg" width="'.$w.'" height="'.$h.'" viewBox="0 0 '.$w.' '.$h.'">';
    foreach ([$y($max), $y(intdiv($max, 2))] as $grid) {
        $svg .= '<line x1="0" y1="'.$grid.'" x2="'.$w.'" y2="'.$grid.'" stroke="#eceef1" stroke-width="1"/>';
    }
    $svg .= '<line x1="0" y1="'.($h - $pad).'" x2="'.$w.'" y2="'.($h - $pad).'" stroke="#9ca3af" stroke-width="1"/>';
    // the earlier period goes underneath, dashed
    for ($s = $series - 1; $s >= 0; $s--) {
        $color = $s === 0 ? $accent : '#9ca3af';
        $svg .= '<polyline points="'.$path($s).'" fill="none" stroke="'.$color.'" stroke-width="'.($s === 0 ? '2.5' : '1.5').'"'.($s === 0 ? '' : ' stroke-dasharray="5,4"').'/>';
        foreach ($columns as $i => $c) {
            $svg .= '<circle cx="'.$x($i).'" cy="'.$y($c['values'][$s]).'" r="'.($s === 0 ? '4' : '3').'" fill="'.$color.'"/>';
        }
    }
    $svg .= '</svg>';
    // "Rp" only fits when there are few points
    $full = fn (int $v) => ($n <= 8 ? 'Rp' : '').number_format($v, 0, ',', '.');
@endphp
<div style="page-break-inside:avoid;">
<img src="data:image/svg+xml;base64,{{ base64_encode($svg) }}" style="width:100%;">
<table class="chart">
    <tr class="axis">
        @foreach ($columns as $c)
            <td>@if ($series === 1)<div class="val">{{ $c['values'][0] > 0 ? $full($c['values'][0]) : '-' }}</div>@endif{{ $c['label'] }}@if (! empty($c['sub']))<div class="muted">{{ $c['sub'] }}</div>@endif</td>
        @endforeach
    </tr>
</table>
</div>
