{{-- Column chart built from a table, because dompdf renders no scripts. $columns: list of {label, sub?, values: list<int>}; one value per series. --}}
@php
    $max = max(1, max(array_map(fn ($c) => max($c['values']), $columns)));
    $series = count($columns[0]['values']);
    $short = fn (int $v) => $v >= 1000000 ? rtrim(rtrim(number_format($v / 1000000, 1, ',', '.'), '0'), ',').'jt' : ($v >= 1000 ? number_format($v / 1000, 0, ',', '.').'rb' : (string) $v);
    $tall = $height ?? 90;
@endphp
<table class="chart">
    <tr class="plot">
        @foreach ($columns as $c)
            @foreach ($c['values'] as $i => $v)
                <td>
                    @if ($series === 1 && $v > 0)<div class="val">{{ $short($v) }}</div>@endif
                    <div class="col" style="height:{{ $v > 0 ? max(2, (int) round($v / $max * $tall)) : 0 }}px;background:{{ $i === 0 ? $accent : '#9ca3af' }};width:{{ $series === 1 ? '22px' : '12px' }};{{ $series === 1 ? '' : ($i === 0 ? 'margin-right:0;' : 'margin-left:0;') }}"></div>
                </td>
            @endforeach
        @endforeach
    </tr>
    <tr class="axis">
        @foreach ($columns as $c)
            <td colspan="{{ $series }}">{{ $c['label'] }}@if (! empty($c['sub']))<div class="muted">{{ $c['sub'] }}</div>@endif</td>
        @endforeach
    </tr>
</table>
