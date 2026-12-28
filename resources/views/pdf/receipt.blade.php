<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
@include('pdf.partials.receipt-style')
<style>
    @page { margin: 10px; }
    .r { border: 0; padding: 0; page-break-inside: auto; }
</style>
</head>
<body>
@include('pdf.partials.receipt-body')
</body>
</html>
