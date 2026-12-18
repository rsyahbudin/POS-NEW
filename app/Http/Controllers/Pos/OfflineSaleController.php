<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Ordering\Actions\SyncOfflineSaleAction;
use App\Domain\Ordering\Exceptions\OrderException;
use App\Domain\Settings\SettingsRepository;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OfflineSaleController extends Controller
{
    /** Replays queued offline sales one by one; each gets its own result so one bad sale never blocks the rest. */
    public function sync(Request $request, SyncOfflineSaleAction $action, SettingsRepository $settings): JsonResponse
    {
        abort_unless((bool) $settings->get('offline.enabled', false), 404);
        $data = $request->validate([
            'sales' => ['required', 'array', 'min:1', 'max:50'],
            'sales.*.uuid' => ['required', 'string', 'max:40'],
            'sales.*.offline_at' => ['required', 'date'],
            'sales.*.customer_name' => ['nullable', 'string', 'max:60'],
            'sales.*.tendered' => ['nullable', 'integer', 'min:0'],
            'sales.*.total' => ['nullable', 'integer', 'min:0'],
            'sales.*.items' => ['required', 'array', 'min:1', 'max:60'],
            'sales.*.items.*.product_id' => ['required', 'integer'],
            'sales.*.items.*.variant_id' => ['nullable', 'integer'],
            'sales.*.items.*.qty' => ['required', 'integer', 'min:1', 'max:99'],
            'sales.*.items.*.note' => ['nullable', 'string', 'max:200'],
        ]);

        $results = [];
        foreach ($data['sales'] as $sale) {
            try {
                $r = $action->handle($this->actor($request), $sale);
                $results[] = ['uuid' => $sale['uuid'], 'ok' => true, 'number' => $r['order']->number, 'total' => (int) $r['order']->grand_total, 'differs' => $r['total_differs'], 'duplicate' => $r['duplicate']];
            } catch (OrderException $e) {
                $results[] = ['uuid' => $sale['uuid'], 'ok' => false, 'error' => $e->getMessage()];
            }
        }

        return response()->json(['results' => $results]);
    }
}
