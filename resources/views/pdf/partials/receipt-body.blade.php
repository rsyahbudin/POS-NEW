        <div class="r">
            <div class="c">
                <div class="b" style="font-size:8.5px">{{ $r['outlet']['name'] }}</div>
                @if ($r['outlet']['address'])<div>{{ $r['outlet']['address'] }}</div>@endif
                @if ($r['outlet']['npwp'])<div>NPWP {{ $r['outlet']['npwp'] }}</div>@endif
                @if ($r['header'])<div>{{ $r['header'] }}</div>@endif
            </div>
            <div class="dash"></div>
            @include('pdf.partials.receipt-line', ['l' => 'No', 'v' => $r['order_number']])
            @include('pdf.partials.receipt-line', ['l' => 'Tanggal', 'v' => $r['date']])
            @if ($r['cashier'])@include('pdf.partials.receipt-line', ['l' => 'Kasir', 'v' => $r['cashier']])@endif
            @if ($r['table'])@include('pdf.partials.receipt-line', ['l' => 'Meja', 'v' => $r['table']])@endif
            @if ($r['call_number'])@include('pdf.partials.receipt-line', ['l' => 'Panggil', 'v' => $r['call_number']])@endif
            @if ($r['label'])@include('pdf.partials.receipt-line', ['l' => 'Tagihan', 'v' => $r['label']])@endif
            <div class="dash"></div>
            @foreach ($r['items'] as $i)
                <div>{{ $i['name'] }}</div>
                @foreach ($i['modifiers'] as $m)<div class="ind">+ {{ $m }}</div>@endforeach
                @include('pdf.partials.receipt-line', ['l' => '  '.$i['qty'].' x '.number_format($i['unit_price'], 0, ',', '.'), 'v' => number_format($i['line_total'], 0, ',', '.')])
            @endforeach
            <div class="dash"></div>
            @include('pdf.partials.receipt-line', ['l' => 'Subtotal', 'v' => number_format($r['subtotal'], 0, ',', '.')])
            @if ($r['discount_total'] > 0)@include('pdf.partials.receipt-line', ['l' => 'Diskon', 'v' => '-'.number_format($r['discount_total'], 0, ',', '.')])@endif
            @if ($r['points_redeemed'])@include('pdf.partials.receipt-line', ['l' => 'Tukar '.$r['points_redeemed']['points'].' poin', 'v' => '-'.number_format($r['points_redeemed']['amount'], 0, ',', '.')])@endif
            @foreach ($r['charges'] as $c)@include('pdf.partials.receipt-line', ['l' => $c['name'].($c['is_inclusive'] ? ' (incl.)' : ''), 'v' => number_format($c['amount'], 0, ',', '.')])@endforeach
            @if ($r['rounding'] != 0)@include('pdf.partials.receipt-line', ['l' => 'Pembulatan', 'v' => number_format($r['rounding'], 0, ',', '.')])@endif
            <table class="l tot"><tr><td>TOTAL</td><td class="v">{{ number_format($r['grand_total'], 0, ',', '.') }}</td></tr></table>
            @foreach ($r['payments'] as $p)@include('pdf.partials.receipt-line', ['l' => $p['method'], 'v' => number_format($p['tendered'], 0, ',', '.')])@endforeach
            @if (! empty($r['deposit']))
                @include('pdf.partials.receipt-line', ['l' => 'DP Booking', 'v' => number_format($r['deposit'], 0, ',', '.')])
                <table class="l tot"><tr><td>SISA BAYAR</td><td class="v">{{ number_format($r['due'], 0, ',', '.') }}</td></tr></table>
            @endif
            @if ($r['change'] > 0)@include('pdf.partials.receipt-line', ['l' => 'Kembali', 'v' => number_format($r['change'], 0, ',', '.')])@endif
            @if ($r['member'])
                <div class="dash"></div>
                @include('pdf.partials.receipt-line', ['l' => 'Member', 'v' => $r['member']['name']])
                @if ($r['member']['earned'])@include('pdf.partials.receipt-line', ['l' => 'Poin didapat', 'v' => '+'.$r['member']['earned']])@endif
                @if ($r['member']['balance'] !== null)@include('pdf.partials.receipt-line', ['l' => 'Saldo poin', 'v' => $r['member']['balance']])@endif
            @endif
            @if ($r['footer'])<div class="c" style="margin-top:3px">{{ $r['footer'] }}</div>@endif
        </div>
