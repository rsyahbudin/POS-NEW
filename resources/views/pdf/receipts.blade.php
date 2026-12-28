<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
@include('pdf.partials.receipt-style')
</head>
<body>
@if ($cover ?? true)
<div class="cover">
    <h1>{{ $title }}</h1>
    <div class="meta">{{ $outlet }} · {{ $count }} struk · total penjualan Rp {{ number_format($total, 0, ',', '.') }} · dicetak {{ $printedAt }}@if ($part) · bagian {{ $part }}@endif</div>
</div>
@endif
@foreach (array_chunk($receipts, 3) as $row)
    <table class="grid"><tr>
    @foreach ($row as $r)
        <td>
        @include('pdf.partials.receipt-body')
        </td>
    @endforeach
    @for ($k = count($row); $k < 3; $k++)<td></td>@endfor
    </tr></table>
@endforeach
</body>
</html>
