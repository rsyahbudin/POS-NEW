<?php

namespace App\Http\Controllers\Pos;

use App\Domain\Floor\Actions\GroupTablesAction;
use App\Domain\Floor\Actions\UngroupTableAction;
use App\Domain\Floor\Models\Table;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use App\Http\Presenters\MenuPresenter;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Gabung / pisah meja sebelum atau sesudah ada bill. */
class TablePartyController extends Controller
{
    public function __construct(private OutletContext $outlet) {}

    public function group(Request $request, GroupTablesAction $action): JsonResponse
    {
        $actor = $this->actor($request);
        abort_unless($this->canManageFloor($actor), 403);

        $data = $request->validate([
            'table_ids' => 'required|array|min:2',
            'table_ids.*' => 'integer|distinct|exists:tables,id',
        ]);

        $message = $action->handle(
            array_map('intval', $data['table_ids']),
            $actor,
            $this->outlet->id(),
        );

        return response()->json([
            'message' => $message,
            'floor' => MenuPresenter::floor($this->outlet->id()),
        ]);
    }

    public function ungroup(Table $table, Request $request, UngroupTableAction $action): JsonResponse
    {
        $actor = $this->actor($request);
        abort_unless($this->canManageFloor($actor), 403);
        abort_unless((int) $table->outlet_id === $this->outlet->id(), 404);

        $message = $action->handle($table, $actor);

        return response()->json([
            'message' => $message,
            'floor' => MenuPresenter::floor($this->outlet->id()),
        ]);
    }

    private function canManageFloor(User $actor): bool
    {
        return $actor->can('create-order')
            || $actor->can('receive-payment')
            || $actor->can('manage-shifts-any');
    }
}
