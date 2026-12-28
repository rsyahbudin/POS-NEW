<?php

namespace App\Http\Controllers\Admin;

use App\Domain\Staffing\Models\JobTitle;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Support\Audit;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** The list the Jabatan field picks from. Users keep the name itself, so a rename follows them. */
class JobTitleController extends Controller
{
    public function store(Request $request): RedirectResponse
    {
        $name = $this->name($request);
        JobTitle::create(['name' => $name]);
        Audit::log('job_title.created', null, ['name' => $name]);

        return back()->with('success', 'Jabatan ditambahkan.');
    }

    public function update(Request $request, JobTitle $jobTitle): RedirectResponse
    {
        $name = $this->name($request, $jobTitle);
        $old = $jobTitle->name;
        DB::transaction(function () use ($jobTitle, $name, $old) {
            $jobTitle->update(['name' => $name]);
            User::query()->where('job_title', $old)->update(['job_title' => $name]);
        });
        Audit::log('job_title.renamed', null, ['from' => $old, 'to' => $name]);

        return back()->with('success', 'Jabatan diubah.');
    }

    public function destroy(JobTitle $jobTitle): RedirectResponse
    {
        $used = User::query()->where('job_title', $jobTitle->name)->count();
        if ($used > 0) {
            return back()->with('error', "Jabatan {$jobTitle->name} masih dipakai {$used} user. Ganti jabatan mereka dulu.");
        }
        $jobTitle->delete();
        Audit::log('job_title.deleted', null, ['name' => $jobTitle->name]);

        return back()->with('success', 'Jabatan dihapus.');
    }

    private function name(Request $request, ?JobTitle $current = null): string
    {
        $data = $request->validate(['name' => ['required', 'string', 'max:60', function (string $attribute, mixed $value, callable $fail) use ($current) {
            // "bar" and "Bar" are one title
            $taken = JobTitle::query()->whereRaw('lower(name) = ?', [mb_strtolower(trim((string) $value))])
                ->when($current, fn ($q) => $q->whereKeyNot($current?->id))->exists();
            if ($taken) {
                $fail('Jabatan itu sudah ada.');
            }
        }]]);

        return trim($data['name']);
    }
}
