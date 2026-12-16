<?php

namespace App\Http\Controllers\Import;

use App\Domain\Import\ImportContext;
use App\Domain\Import\Importer;
use App\Domain\Import\ImportService;
use App\Domain\Import\MenuPhotoPack;
use App\Domain\Import\TemplateBuilder;
use App\Domain\Settings\OutletContext;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;

/** Excel templates and imports. Each import type is guarded by the permission of the screen it belongs to. */
class ImportController extends Controller
{
    public function __construct(private ImportService $imports, private OutletContext $outlet) {}

    public function info(Request $request, string $type): JsonResponse
    {
        $importer = $this->importer($request, $type);

        return response()->json(['title' => $importer->title(), 'extra' => $importer->extraFields(), 'notes' => $importer->notes()]);
    }

    public function template(Request $request, string $type): StreamedResponse
    {
        $importer = $this->importer($request, $type);

        return TemplateBuilder::download(
            $importer->filename(),
            $importer->columns(),
            $importer->templateRows($this->outlet->id()),
            $importer->notes(),
            $importer->lists($this->outlet->id()),
            examples: $importer->exampleRows(),
        );
    }

    public function preview(Request $request, string $type): JsonResponse
    {
        $importer = $this->importer($request, $type);
        $request->validate([
            'file' => 'required|file|mimes:xlsx,xls,csv,txt|max:4096',
            'photos' => 'nullable|file|extensions:zip|max:65536',
        ]);

        $pack = $this->photos($request, $importer);
        try {
            $ctx = $this->context($request, $importer, []);
            $ctx->photos = $pack;

            return response()->json($this->imports->preview($importer, $request->file('file')->getRealPath(), $ctx));
        } finally {
            $pack?->close();
        }
    }

    public function apply(Request $request, string $type): JsonResponse
    {
        $importer = $this->importer($request, $type);
        if (is_string($request->input('rows'))) {
            $request->merge(['rows' => json_decode($request->input('rows'), true)]);
        }
        if (is_string($request->input('extra'))) {
            $request->merge(['extra' => json_decode($request->input('extra'), true)]);
        }
        $data = $request->validate([
            'rows' => 'required|array|min:1|max:2000', 'rows.*.line' => 'required|integer', 'rows.*.cells' => 'required|array', 'extra' => 'nullable|array',
            'photos' => 'nullable|file|extensions:zip|max:65536',
        ]);

        $pack = $this->photos($request, $importer);
        try {
            $ctx = $this->context($request, $importer, $data['extra'] ?? []);
            $ctx->photos = $pack;

            return response()->json(['message' => $this->imports->apply($importer, $data['rows'], $ctx)]);
        } finally {
            $pack?->close();
        }
    }

    private function photos(Request $request, Importer $importer): ?MenuPhotoPack
    {
        if ($importer->key() !== 'products' || ! $request->hasFile('photos')) {
            return null;
        }

        return MenuPhotoPack::fromUpload($request->file('photos'));
    }

    private function importer(Request $request, string $type): Importer
    {
        $importer = $this->imports->find($type);
        abort_unless($importer->allows($this->actor($request)), 403);

        return $importer;
    }

    /** @param  array<string, mixed>  $extra */
    private function context(Request $request, Importer $importer, array $extra): ImportContext
    {
        $allowed = array_column($importer->extraFields(), 'key');

        return new ImportContext($this->outlet->id(), $this->actor($request), array_intersect_key($extra, array_flip($allowed)));
    }
}
