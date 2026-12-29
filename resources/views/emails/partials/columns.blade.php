{{-- Column chart built from a table, because dompdf renders no scripts. $columns: list of {label, sub?, values: list<int>}; one value per series. --}}
@php
    $max = max(1, max(array_map(fn ($c) => max($c['values']), $columns)));
    $series = count($columns[0]['values']);
    // "Rp" only fits above the bars when there are few of them.
    $full = fn (int $v) => (count($columns) <= 8 ? 'Rp' : '').number_format($v, 0, ',', '.');
    $tall = $height ?? 90;
@endphp
<table class="chart">
    <tr class="plot">
        @foreach ($columns as $c)
            @foreach ($c['values'] as $i => $v)
                <td>
                    @if ($series === 1 && $v > 0)<div class="val">{{ $full($v) }}</div>@endif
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
