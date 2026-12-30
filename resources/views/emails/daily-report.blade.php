{{-- The attached PDF of the daily report. The email body itself is daily-report-brief. --}}
<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<style>
    @page { margin: 34px 34px 40px; }
    body { font-family: 'DejaVu Sans', sans-serif; font-size: 10.5px; line-height: 1.4; color: #111827; margin: 0; }
    table { width: 100%; border-collapse: collapse; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    th { text-align: left; font-size: 9px; font-weight: bold; color: #4b5563; padding: 5px 6px; border-bottom: 1px solid #111827; }
    td { padding: 5px 6px; border-bottom: 1px solid #e5e7eb; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; }
    .nowrap { white-space: nowrap; }
    .muted { color: #6b7280; }
    .total td { font-weight: bold; border-top: 1px solid #111827; border-bottom: 0; }
    h1 { font-size: 18px; margin: 0; }
    h2 { font-size: 12px; margin: 20px 0 6px; page-break-after: avoid; }
    h3 { font-size: 10px; margin: 10px 0 2px; page-break-after: avoid; }
    .empty { color: #6b7280; margin: 0; }
    .head { border-bottom: 3px solid {{ $accent }}; padding-bottom: 8px; }
    .big { font-size: 26px; font-weight: bold; line-height: 1.2; }
    .two > tbody > tr > td { border: 0; padding: 0; }
    .two .gap { width: 4%; }
    .chart { table-layout: fixed; page-break-inside: avoid; }
    .chart td { border: 0; padding: 0 1px; text-align: center; }
    .chart .plot td { vertical-align: bottom; border-bottom: 1px solid #9ca3af; }
    .chart .col { margin: 0 auto; border-radius: 3px 3px 0 0; }
    .chart .val { font-size: 7.5px; white-space: nowrap; color: #374151; margin-bottom: 2px; }
    .chart .axis td { font-size: 8px; padding-top: 3px; vertical-align: top; }
    .key { display: inline-block; width: 8px; height: 8px; margin: 0 4px 0 0; }
</style>
</head>
<body>
@php
    $m = fn (int $v) => ($v < 0 ? '-' : '').'Rp'.number_format(abs($v), 0, ',', '.');
    $change = $compare['change_percent'];
    $compareDay = \Carbon\CarbonImmutable::parse($reportDate)->subDays(7)->translatedFormat('l, d M');
    $weekTotal = (int) collect($week)->sum('total');
    $one = count($recorders) === 1 && count($receivers) === 1 && $recorders[0]['name'] === $receivers[0]['name'];
@endphp

<div class="head">
    <div class="muted">{{ $outlet }}</div>
    <h1>Laporan harian · {{ $dateLabel }}</h1>
</div>

<table class="two" style="margin-top:14px;"><tr>
    <td style="width:48%;">
        <div class="muted">Net Sales</div>
        <div class="big">{{ $m($s->netSales) }}</div>
        <div class="muted">Penjualan setelah diskon, sebelum pajak{{ $s->service ? ' dan service' : '' }}.</div>
        <div class="muted">
            @if ($change === null) Tidak ada penjualan pada {{ $compareDay }} sebagai pembanding.
            @else {{ $change >= 0 ? 'Naik' : 'Turun' }} {{ abs($change) }}% dibanding {{ $compareDay }} saja ({{ $m($compare['last_week_revenue']) }}). @endif
        </div>
    </td>
    <td class="gap"></td>
    <td style="width:48%;">
        <table>
            <tr><td>Gross Sales<div class="muted">Sebelum potongan, termasuk pajak{{ $s->service ? ' dan service' : '' }}</div></td><td class="r">{{ $m($s->net + $s->discounts + $s->refunds) }}</td></tr>
            <tr><td>Diskon</td><td class="r">{{ $m(-$s->discounts) }}</td></tr>
            <tr><td>Refund</td><td class="r">{{ $m(-$s->refunds) }}</td></tr>
            <tr><td><strong>Total diterima</strong></td><td class="r"><strong>{{ $m($s->net) }}</strong></td></tr>
            @if ($s->service)<tr><td>Service</td><td class="r">{{ $m($s->service) }}</td></tr>@endif
            <tr><td>Pajak</td><td class="r">{{ $m($s->tax) }}</td></tr>
            <tr><td>Jumlah order</td><td class="r">{{ $s->orders }}</td></tr>
            <tr><td>Rata-rata per order</td><td class="r">{{ $m($average) }}</td></tr>
        </table>
    </td>
</tr></table>

<h2>Perlu dicek</h2>
<p class="muted" style="margin:0 0 4px;">Pembatalan menghitung item batal dan item di order yang dibatalkan.</p>
<table>
    <tr><td>Pembatalan</td><td class="r">{{ $s->voidItems }} item · {{ $m($s->voidValue) }}</td></tr>
    @if ($s->compItems > 0)<tr><td>Komplimen</td><td class="r">{{ $s->compItems }} item · {{ $m($s->compValue) }}</td></tr>@endif
    <tr><td>Selisih kas</td><td class="r" style="color:{{ $s->cashDifference === 0 ? '#047857' : '#b91c1c' }};">{{ $s->cashDifference === 0 ? 'Cocok' : $m($s->cashDifference) }}</td></tr>
</table>

@if ($deposits['received'] !== [] || $deposits['closed'] !== [] || $deposits['used'] > 0)
<h2>DP pelanggan</h2>
<p class="muted" style="margin:0 0 4px;">Uang muka dihitung sebagai penjualan saat tagihan lunas. DP yang dipakai hari ini uangnya bisa saja sudah masuk di hari lain.</p>
<table>
    @foreach ($deposits['received'] as $d)<tr><td>Diterima: {{ $d['name'] }} <span class="muted">· {{ $d['code'] }} · datang {{ \Carbon\CarbonImmutable::parse($d['visit'])->translatedFormat('d M') }} · {{ $d['method'] }}</span></td><td class="r">{{ $m($d['amount']) }}</td></tr>@endforeach
    @if ($deposits['used'] > 0)<tr><td>Dipakai di tagihan hari ini</td><td class="r">{{ $m($deposits['used']) }}</td></tr>@endif
    @foreach ($deposits['closed'] as $d)<tr><td>{{ $d['outcome'] }}: {{ $d['name'] }} <span class="muted">· {{ $d['code'] }}</span></td><td class="r">{{ $m($d['amount']) }}</td></tr>@endforeach
    <tr class="total"><td>DP yang masih disimpan</td><td class="r">{{ $m($deposits['outstanding']) }}</td></tr>
</table>
@endif

@if ($notes !== [])
<h2>Catatan station</h2>
<table>
    @foreach ($notes as $note)
        <tr><td style="width:110px;"><strong>{{ $note['station'] }}</strong>@if ($note['by'])<div class="muted">{{ $note['by'] }}</div>@endif</td><td>{!! nl2br(e($note['body'])) !!}</td></tr>
    @endforeach
</table>
@endif

@if ($feedback !== [])
<h2>Kritik &amp; saran pelanggan</h2>
<table>
    @foreach ($feedback as $f)
        <tr><td style="width:170px;"><strong>{{ $f['label'] }}</strong><div class="muted">Meja {{ $f['table'] }} · {{ $f['at'] }}@if ($f['name']) · {{ $f['name'] }}@endif</div></td><td>{{ $f['message'] ?: '-' }}</td></tr>
    @endforeach
</table>
@endif

<table class="two"><tr>
    <td style="width:48%;">
        <h2>Per metode bayar</h2>
        @if ($s->byMethod === [])<p class="empty">Belum ada pembayaran.</p>
        @else
        <table>
            @foreach ($s->byMethod as $name => $total)<tr><td>{{ $name }}</td><td class="r">{{ $m($total) }}</td></tr>@endforeach
            <tr class="total"><td>Total</td><td class="r">{{ $m((int) array_sum($s->byMethod)) }}</td></tr>
        </table>
        @endif
    </td>
    <td class="gap"></td>
    <td style="width:48%;">
        <h2>Per tipe order</h2>
        @if ($types === [])<p class="empty">Belum ada order.</p>
        @else
        <table>
            @foreach ($types as $t)<tr><td>{{ $t['name'] }} <span class="muted">· {{ $t['orders'] }} order</span></td><td class="r">{{ $m($t['total']) }}</td></tr>@endforeach
        </table>
        @endif
    </td>
</tr></table>

@if ($shifts !== [])
<h2>Rekap per shift</h2>
@foreach ($shifts as $sh)
<div style="page-break-inside:avoid;">
    <h3>{{ $sh['who'] }} <span class="muted">· {{ $sh['opened'] }} – {{ $sh['closed'] }}{{ $sh['closer'] ? ' (ditutup '.$sh['closer'].')' : '' }}</span></h3>
    <table class="two"><tr>
        <td style="width:48%;">
            <table>
                @foreach ($sh['methods'] as $name => $total)<tr><td>{{ $name }}</td><td class="r">{{ $m($total) }}</td></tr>@endforeach
                <tr class="total"><td>Total penjualan</td><td class="r">{{ $m($sh['total']) }}</td></tr>
            </table>
        </td>
        <td class="gap"></td>
        <td style="width:48%;">
            <table>
                <tr><td>Modal awal</td><td class="r">{{ $m($sh['opening']) }}</td></tr>
                <tr><td>Kas seharusnya</td><td class="r">{{ $m($sh['expected']) }}</td></tr>
                <tr><td>Kas dihitung</td><td class="r">{{ $m($sh['counted']) }}</td></tr>
                <tr class="total"><td>Selisih{{ $sh['reason'] ? ' ('.$sh['reason'].')' : '' }}</td><td class="r" style="color:{{ $sh['difference'] === 0 ? '#047857' : '#b91c1c' }};">{{ $sh['difference'] === 0 ? 'Cocok' : $m($sh['difference']) }}</td></tr>
            </table>
        </td>
    </tr></table>
</div>
@endforeach
@endif

<h2>Pengeluaran kas</h2>
@if ($expenses['items'] === [])<p class="empty">Tidak ada pengeluaran kas hari ini.</p>
@else
<table>
    <thead><tr><th>Keterangan</th><th>Sumber</th><th>Oleh</th><th class="r">Jumlah</th></tr></thead>
    @foreach ($expenses['items'] as $e)
        <tr><td>{{ $e['label'] }}</td><td class="nowrap">{{ $e['source'] }}</td><td>{{ $e['by'] ?? '-' }}</td><td class="r">{{ $m($e['amount']) }}</td></tr>
    @endforeach
    <tr class="total"><td colspan="3">Total pengeluaran</td><td class="r">{{ $m($expenses['total']) }}</td></tr>
</table>
@endif

@if ($cashIn !== [])
<h2>Kas masuk ke laci</h2>
<table>
    <thead><tr><th>Jam</th><th>Keterangan</th><th>Oleh</th><th class="r">Jumlah</th></tr></thead>
    @foreach ($cashIn as $c)<tr><td>{{ $c['time'] }}</td><td>{{ $c['label'] }}</td><td>{{ $c['by'] ?? '-' }}</td><td class="r">{{ $m($c['amount']) }}</td></tr>@endforeach
    <tr class="total"><td colspan="3">Total kas masuk</td><td class="r">{{ $m((int) array_sum(array_column($cashIn, 'amount'))) }}</td></tr>
</table>
@endif

<h2>Order dibatalkan</h2>
@if ($cancelled === [])<p class="empty">Tidak ada order yang dibatalkan.</p>
@else
<table>
    <thead><tr><th>Jam</th><th>Order</th><th>Isi</th><th>Alasan</th><th>Oleh</th><th class="r">Nilai</th></tr></thead>
    @foreach ($cancelled as $c)
        <tr><td>{{ $c['time'] }}</td><td class="nowrap">{{ $c['number'] }}@if ($c['table'] || $c['customer'])<div class="muted">{{ collect([$c['table'], $c['customer']])->filter()->implode(' · ') }}</div>@endif</td><td>{{ $c['items'] ?: '-' }}</td><td>{{ $c['reason'] ?: '-' }}</td><td>{{ $c['by'] ?? '-' }}</td><td class="r">{{ $m($c['value']) }}</td></tr>
    @endforeach
    <tr class="total"><td colspan="5">{{ count($cancelled) }} order</td><td class="r">{{ $m((int) array_sum(array_column($cancelled, 'value'))) }}</td></tr>
</table>
@endif

<h2>Item dibatalkan</h2>
@if ($voided === [])<p class="empty">Tidak ada item yang dibatalkan.</p>
@else
<table>
    <thead><tr><th>Jam</th><th>Order</th><th>Menu</th><th>Alasan</th><th>Oleh</th><th class="r">Nilai</th></tr></thead>
    @foreach ($voided as $v)<tr><td>{{ $v['time'] }}</td><td class="nowrap">{{ $v['number'] }}</td><td>{{ $v['qty'] }}× {{ $v['name'] }}</td><td>{{ $v['reason'] ?: '-' }}</td><td>{{ $v['by'] ?? '-' }}</td><td class="r">{{ $m($v['value']) }}</td></tr>@endforeach
    <tr class="total"><td colspan="5">Total item dibatalkan</td><td class="r">{{ $m((int) array_sum(array_column($voided, 'value'))) }}</td></tr>
</table>
@endif

@if ($comps !== [])
<h2>Komplimen</h2>
<table>
    <thead><tr><th>Order</th><th>Menu</th><th>Alasan</th><th>Disetujui</th><th class="r">Nilai</th></tr></thead>
    @foreach ($comps as $c)<tr><td class="nowrap">{{ $c['number'] }}</td><td>{{ $c['qty'] }}× {{ $c['name'] }}{{ $c['type'] === 'Staff meal' ? ' (staff meal)' : '' }}</td><td>{{ $c['reason'] ?: '-' }}</td><td>{{ $c['by'] ?? '-' }}</td><td class="r">{{ $m($c['value']) }}</td></tr>@endforeach
    <tr class="total"><td colspan="4">Total</td><td class="r">{{ $m($s->compValue) }}</td></tr>
</table>
@endif

@if ($discountList !== [])
<h2>Diskon</h2>
<table>
    <thead><tr><th>Order</th><th>Alasan</th><th>Oleh</th><th class="r">Jumlah</th></tr></thead>
    @foreach ($discountList as $d)<tr><td class="nowrap">{{ $d['number'] }}</td><td>{{ $d['reason'] }}</td><td>{{ $d['by'] ?? '-' }}</td><td class="r">{{ $m($d['amount']) }}</td></tr>@endforeach
</table>
@endif

@if ($refundList !== [])
<h2>Refund</h2>
<table>
    <thead><tr><th>Jam</th><th>Order</th><th>Alasan</th><th>Disetujui</th><th class="r">Jumlah</th></tr></thead>
    @foreach ($refundList as $r)<tr><td>{{ $r['time'] }}</td><td class="nowrap">{{ $r['number'] }}</td><td>{{ $r['reason'] }}</td><td>{{ $r['by'] ?? '-' }}</td><td class="r">{{ $m($r['amount']) }}</td></tr>@endforeach
</table>
@endif

@if ($top !== [])
<h2>Menu terlaris <span class="muted" style="font-weight:normal;">· 5 teratas menurut jumlah terjual</span></h2>
<table>
    <thead><tr><th style="width:24px;">No</th><th>Menu</th><th class="r">Terjual</th><th class="r">Penjualan</th></tr></thead>
    @foreach ($top as $p)<tr><td>{{ $loop->iteration }}</td><td>{{ $p['name'] }}</td><td class="r">{{ $p['qty'] }}</td><td class="r">{{ $m($p['total']) }}</td></tr>@endforeach
</table>
@endif

@if ($hours !== [])
<div style="page-break-inside:avoid;">
<h2>Penjualan per jam</h2>
<p class="muted" style="margin:0 0 6px;">Order dihitung pada jam saat order selesai dibayar, bukan saat mulai dipesan. Angka di atas batang dalam rupiah.</p>
@include('emails.partials.columns', ['columns' => array_map(fn ($h) => ['label' => $h['hour'].':00', 'sub' => $h['orders'].' order', 'values' => [(int) $h['total']]], array_values($hours))])
</div>
@endif

@if (count($week) > 1 && ! \Carbon\CarbonImmutable::parse($reportDate)->isSunday())
<div style="page-break-inside:avoid;">
<h2>7 hari terakhir</h2>
<p class="muted" style="margin:0 0 4px;">Uang diterima per hari (termasuk pajak{{ $s->service ? ' dan service' : '' }}, dikurangi refund). Setiap batang berisi satu hari, bukan penjumlahan.</p>
@include('emails.partials.columns', ['columns' => array_map(fn ($d) => ['label' => $d['name'], 'sub' => $d['tag'] ?? null, 'values' => [(int) $d['total']]], array_values($week))])
<table style="margin-top:8px;">
    <tr class="total"><td>Jumlah 7 hari</td><td class="r">{{ $m($weekTotal) }}</td></tr>
    <tr><td>Rata-rata per hari (jumlah dibagi 7)</td><td class="r">{{ $m(intdiv($weekTotal, 7)) }}</td></tr>
</table>
</div>
@endif

@if ($one)
<h2>Dilayani oleh</h2>
<table><tr><td>{{ $recorders[0]['name'] }} <span class="muted">· {{ $recorders[0]['orders'] }} order</span></td><td class="r">{{ $m($recorders[0]['total']) }}</td></tr></table>
@else
@foreach (['Order dicatat oleh' => $recorders, 'Pembayaran diterima oleh' => $receivers] as $title => $rows)
@if ($rows !== [])
<h2>{{ $title }}</h2>
<table>
    @foreach ($rows as $r)<tr><td>{{ $r['name'] }} <span class="muted">· {{ $r['orders'] }} order</span></td><td class="r">{{ $m($r['total']) }}</td></tr>@endforeach
</table>
@endif
@endforeach
@endif

@foreach ($comparisons as $c)
<div style="page-break-inside:avoid;{{ $loop->first ? 'page-break-before:always;' : '' }}">
<h2>{{ $c['title'] }}</h2>
<p class="muted" style="margin:0 0 4px;">{{ $c['now'] }} {{ $c['label'] }} dibanding {{ mb_strtolower($c['previous']) }} {{ $c['previousLabel'] }}.</p>
<table>
    <thead><tr><th></th><th class="r">{{ $c['now'] }}</th><th class="r">{{ $c['previous'] }}</th><th class="r">Perubahan</th></tr></thead>
    @foreach ($c['rows'] as $row)
        <tr><td>{{ $row['name'] }}</td><td class="r">{{ $row['money'] ? $m($row['now']) : $row['now'] }}</td><td class="r">{{ $row['money'] ? $m($row['previous']) : $row['previous'] }}</td><td class="r">{{ $row['change'] === null ? '-' : ($row['change'] > 0 ? '+' : '').str_replace('.', ',', (string) $row['change']).'%' }}</td></tr>
    @endforeach
</table>
<h3>{{ $c['partsTitle'] }}</h3>
<div class="muted" style="margin:0 0 6px;"><span class="key" style="background:{{ $accent }};"></span>{{ $c['now'] }} &nbsp;&nbsp;<span class="key" style="background:#9ca3af;"></span>{{ $c['previous'] }}</div>
@include('emails.partials.columns', ['columns' => array_map(fn ($d) => ['label' => str_replace('Tanggal ', '', count($c['parts']) > 7 ? mb_substr($d['name'], 0, 3) : $d['name']), 'values' => [(int) $d['now'], (int) $d['previous']]], $c['parts'])])
<table style="margin-top:8px;">
    <thead><tr><th>Periode</th><th class="r">{{ $c['now'] }}</th><th class="r">{{ $c['previous'] }}</th></tr></thead>
    @foreach ($c['parts'] as $d)<tr><td>{{ $d['name'] }}</td><td class="r">{{ $m($d['now']) }}</td><td class="r">{{ $m($d['previous']) }}</td></tr>@endforeach
</table>
</div>
@endforeach

</body>
</html>
