<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Floor\Models\GuestFeedback;
use App\Domain\Settings\OutletContext;
use App\Domain\Settings\SettingsRepository;
use App\Http\Controllers\Controller;
use App\Support\BusinessDate;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Response;

class FeedbackController extends Controller
{
    public function index(Request $request, OutletContext $outlet, SettingsRepository $settings): Response
    {
        $data = $request->validate(['from' => 'nullable|date_format:Y-m-d', 'to' => 'nullable|date_format:Y-m-d|after_or_equal:from']);
        $to = $data['to'] ?? BusinessDate::for();
        $from = $data['from'] ?? CarbonImmutable::parse($to)->subDays(29)->toDateString();

        $base = GuestFeedback::query()->where('outlet_id', $outlet->id())->whereDate('business_date', '>=', $from)->whereDate('business_date', '<=', $to);
        $counts = (clone $base)->selectRaw('rating, count(*) as n')->groupBy('rating')->pluck('n', 'rating');

        return Inertia::render('admin/feedback', [
            'filters' => ['from' => $from, 'to' => $to],
            'enabled' => (bool) $settings->get('qr.feedback', false),
            'counts' => collect(GuestFeedback::RATINGS)->map(fn (string $label, int $rating) => ['rating' => $rating, 'label' => $label, 'count' => (int) ($counts[$rating] ?? 0)])->values(),
            'rows' => $base->with('table:id,name')->latest('id')->paginate(50)->withQueryString()->through(fn (GuestFeedback $f) => $f->present()),
        ]);
    }
}
