<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Booking\Models\EventCategory;
use App\Http\Controllers\Controller;
use App\Support\Audit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The list of event kinds, kept from the recap page. */
class EventCategoryController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $name = $this->name($request);
        EventCategory::create(['name' => $name]);
        Audit::log('event_category.created', null, ['name' => $name], $request->user());

        return back()->with('success', "Kategori {$name} ditambahkan.");
    }

    public function update(Request $request, EventCategory $category): RedirectResponse
    {
        $old = $category->name;
        $category->update(['name' => $this->name($request, $category)]);
        Audit::log('event_category.updated', null, ['from' => $old, 'to' => $category->name], $request->user());

        return back()->with('success', 'Kategori diperbarui.');
    }

    /** Events of a removed kind stay, without a category. */
    public function destroy(Request $request, EventCategory $category): RedirectResponse
    {
        $category->delete();
        Audit::log('event_category.deleted', null, ['name' => $category->name], $request->user());

        return back()->with('success', 'Kategori dihapus.');
    }

    private function name(Request $request, ?EventCategory $category = null): string
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:60', Rule::unique('event_categories', 'name')->ignore($category?->id)]]);

        return trim($data['name']);
    }
}
