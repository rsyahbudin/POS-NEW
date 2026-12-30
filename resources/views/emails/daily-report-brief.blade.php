<!doctype html>
<html lang="id">
<body style="margin:0;padding:16px;background:#ffffff;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.55;color:#111827;">
@php
    $m = fn (int $v) => 'Rp'.number_format($v, 0, ',', '.');
    $change = $compare['change_percent'];
@endphp
<p style="margin:0 0 14px;">Halo,</p>
<p style="margin:0 0 14px;">Berikut ringkasan penjualan <strong>{{ $outlet }}</strong> untuk {{ $dateLabel }}.</p>
<ul style="margin:0 0 14px;padding-left:20px;">
    <li>Net Sales: <strong>{{ $m($s->netSales) }}</strong> (total diterima {{ $m($s->net) }})@if ($change !== null) ({{ $change >= 0 ? 'naik' : 'turun' }} {{ abs($change) }}% dari hari yang sama minggu lalu)@endif</li>
    <li>Jumlah order: {{ $s->orders }} (rata-rata {{ $m($average) }} per order)</li>
    @if ($s->byMethod !== [])
        <li>Metode bayar: @foreach ($s->byMethod as $name => $total){{ $name }} {{ $m($total) }}{{ $loop->last ? '' : ', ' }}@endforeach</li>
    @endif
    @if ($s->discounts > 0)<li>Diskon: {{ $m($s->discounts) }}</li>@endif
    @if ($s->refunds > 0)<li>Refund: {{ $m($s->refunds) }}</li>@endif
    @if ($s->voidItems > 0)<li>Pembatalan: {{ $s->voidItems }} item ({{ $m($s->voidValue) }})</li>@endif
    <li>Selisih kas: {{ $s->cashDifference === 0 ? 'cocok' : $m($s->cashDifference) }}</li>
</ul>
@if ($deposits['received'] !== [] || $deposits['closed'] !== [] || $deposits['used'] > 0)
    <p style="margin:0 0 14px;"><strong>DP pelanggan</strong>: diterima {{ $m((int) array_sum(array_column($deposits['received'], 'amount'))) }}, dipakai {{ $m($deposits['used']) }}, masih disimpan {{ $m($deposits['outstanding']) }}.</p>
@endif
@foreach ($comparisons as $c)
    <p style="margin:0 0 6px;"><strong>{{ $c['title'] }}</strong>: {{ $c['label'] }} dibanding {{ $c['previousLabel'] }}</p>
    <ul style="margin:0 0 14px;padding-left:20px;">
        @foreach ($c['rows'] as $row)
            <li>{{ $row['name'] }}: {{ $row['money'] ? $m($row['now']) : $row['now'] }} ({{ mb_strtolower($c['previous']) }} {{ $row['money'] ? $m($row['previous']) : $row['previous'] }})</li>
        @endforeach
    </ul>
@endforeach
@if ($shifts !== [])
    <p style="margin:0 0 6px;"><strong>Rekap per shift</strong></p>
    <ul style="margin:0 0 14px;padding-left:20px;">
        @foreach ($shifts as $sh)
            <li>
                <strong>{{ $sh['who'] }}</strong> · {{ $sh['opened'] }} – {{ $sh['closed'] }}{{ $sh['closer'] ? ' (ditutup '.$sh['closer'].')' : '' }}<br>
                Modal awal {{ $m($sh['opening']) }}@if (count($shifts) > 1)@foreach ($sh['methods'] as $name => $total) · {{ $name }} {{ $m($total) }}@endforeach · Total penjualan {{ $m($sh['total']) }}@endif<br>
                @if ($sh['booking'] !== [])
                    Uang booking (bukan penjualan): @foreach ($sh['booking'] as $b){{ $b['name'] }} {{ $m($b['total']) }}{{ $loop->last ? '' : ', ' }}@endforeach<br>
                @endif
                Kas seharusnya {{ $m($sh['expected']) }} · kas dihitung {{ $m($sh['counted']) }} · selisih {{ $sh['difference'] === 0 ? 'cocok' : $m($sh['difference']) }}{{ $sh['reason'] ? ' ('.$sh['reason'].')' : '' }}
            </li>
        @endforeach
    </ul>
@endif
@if ($notes !== [])
    <p style="margin:0 0 6px;"><strong>Eval hari ini</strong></p>
    <ul style="margin:0 0 14px;padding-left:20px;">
        @foreach ($notes as $note)
            <li>@if ($note['by'])<strong>{{ $note['by'] }}</strong><br>@endif{!! nl2br(e($note['body'])) !!}</li>
        @endforeach
    </ul>
@endif
@if ($feedback !== [])
    <p style="margin:0 0 6px;"><strong>Kritik &amp; saran pelanggan ({{ count($feedback) }})</strong></p>
    <ul style="margin:0 0 14px;padding-left:20px;">
        @foreach ($feedback as $f)
            <li>{{ $f['label'] }} · Meja {{ $f['table'] }}@if ($f['name']) · {{ $f['name'] }}@endif @if ($f['message'])<br>"{{ $f['message'] }}"@endif</li>
        @endforeach
    </ul>
@endif
<p style="margin:0 0 14px;">Rincian lengkap (grafik per jam, menu terlaris, dan staf) ada di PDF terlampir.</p>
<p style="margin:0;">Salam,<br>{{ $outlet }}</p>
</body>
</html>
