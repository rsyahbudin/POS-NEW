<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/** Job titles are picked from a list, so attendance reports group people the same way. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('job_titles', function (Blueprint $t) {
            $t->id();
            $t->string('name', 60)->unique();
            $t->timestamps();
        });
        // what was typed by hand so far stays selectable
        $typed = DB::table('users')->whereNotNull('job_title')->distinct()->pluck('job_title')->all();
        $defaults = [
            'Ass. Barista',
            'Ass. Chef',
            'Barista',
            'Chef',
            'Customer Service',
            'Customer Service & HRD',
            'Finance',
            'Food & Beverage Manager',
            'Freelance',
            'General Affair',
            'Head Bar',
            'Head Social Media',
            'Head Waiters',
            'Helper GA',
            'Helper Ops',
            'Helper Park',
            'Human Resource & Development',
            'IT',
            'Junior Waiter/es',
            'Keamanan',
            'Kebersihan',
            'MOD',
            'Marketing',
            'Photography & Videography',
            'Procurement',
            'Product Manager',
            'Senior Waiter/es',
            'Social Media Management',
            'Training',
            'Unit Manager',
        ];
        $names = collect([...$typed, ...$defaults])->unique(fn (string $n) => mb_strtolower($n))->values();
        DB::table('job_titles')->insert($names->map(fn (string $n) => ['name' => $n, 'created_at' => now(), 'updated_at' => now()])->all());
        // spellings that differ only in capitals become the one in the list
        foreach ($names as $name) {
            DB::table('users')->whereRaw('lower(job_title) = ?', [mb_strtolower($name)])->update(['job_title' => $name]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('job_titles');
    }
};
