<?php

namespace App\Http\Controllers\Receipt;

use App\Domain\Payment\Models\Bill;
use App\Http\Controllers\Controller;
use App\Http\Presenters\ReceiptPresenter;
use App\Support\Audit;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response as HttpResponse;
use Inertia\Inertia;
use Inertia\Response;

class ReceiptController extends Controller
{
    /** Public tokenised link (shareable over WhatsApp). Unguessable ULID; no customer data stored. */
    public function show(string $publicId): Response
    {
        Inertia::setRootView('public');

        $bill = Bill::query()->where('public_id', $publicId)->firstOrFail();

        return Inertia::render('receipt/show', ['receipt' => ReceiptPresenter::forBill($bill)]);
    }

    /** The same receipt as a file on 80 mm wide paper, so a guest can keep it on the phone. */
    public function pdf(string $publicId): HttpResponse
    {
        $bill = Bill::query()->where('public_id', $publicId)->firstOrFail();
        $receipt = ReceiptPresenter::forBill($bill);

        // dompdf needs the paper height up front: start from an estimate and grow until it fits on one page.
        $height = 300 + count($receipt['items']) * 24;
        do {
            $pdf = Pdf::loadView('pdf.receipt', ['r' => $receipt])->setPaper([0, 0, 226, $height]);
            $pdf->render();
            $height += 120;
        } while ($pdf->getDomPDF()->getCanvas()->get_page_count() > 1 && $height < 5000);

        return $pdf->download("struk-{$receipt['order_number']}.pdf");
    }

    public function data(Bill $bill, Request $request): JsonResponse
    {
        abort_unless($this->actor($request)->can('receive-payment') || $this->actor($request)->can('create-order'), 403);

        return response()->json(['receipt' => ReceiptPresenter::forBill($bill)]);
    }

    /** Reprints are labelled COPY and written to the audit log (PRD 4.13). */
    public function reprint(Bill $bill, Request $request): JsonResponse
    {
        abort_unless($this->actor($request)->canAny(['receive-payment', 'reprint-receipt']), 403);
        Audit::log('receipt.reprinted', $bill, ['order' => $bill->order->number, 'bill' => $bill->id]);

        return response()->json(['receipt' => ReceiptPresenter::forBill($bill, copy: true)]);
    }
}
