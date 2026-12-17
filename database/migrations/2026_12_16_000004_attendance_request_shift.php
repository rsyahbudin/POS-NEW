<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_requests', function (Blueprint $t) {
            $t->foreignId('work_shift_type_id')->nullable()->after('kind')->constrained('work_shift_types')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('attendance_requests', function (Blueprint $t) {
            $t->dropConstrainedForeignId('work_shift_type_id');
        });
    }
};
