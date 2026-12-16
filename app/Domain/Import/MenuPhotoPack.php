<?php

namespace App\Domain\Import;

use App\Domain\Ordering\Exceptions\OrderException;
use Illuminate\Http\UploadedFile;
use ZipArchive;

/** Photos uploaded with a menu import: a ZIP whose file names match the Foto column, SKU, or menu name. */
final class MenuPhotoPack
{
    private const MAX_FILES = 500;

    private const MAX_FILE_BYTES = 15 * 1024 * 1024;

    private const MAX_TOTAL_BYTES = 80 * 1024 * 1024;

    /** @var array<string, array{path: string, name: string}> lowercase basename => extracted file */
    private array $files = [];

    /** @var array<string, true> */
    private array $ambiguous = [];

    private function __construct(private string $dir) {}

    public static function fromUpload(?UploadedFile $file): ?self
    {
        if ($file === null) {
            return null;
        }

        $zip = new ZipArchive;
        if ($zip->open($file->getRealPath()) !== true) {
            throw new OrderException('ZIP foto tidak bisa dibuka. Pakai file .zip.');
        }

        $dir = sys_get_temp_dir().'/menu-photos-'.bin2hex(random_bytes(6));
        if (! mkdir($dir) && ! is_dir($dir)) {
            $zip->close();
            throw new OrderException('ZIP foto tidak bisa dibaca.');
        }

        $pack = new self($dir);
        $total = 0;

        try {
            for ($i = 0; $i < $zip->numFiles; $i++) {
                $name = (string) $zip->getNameIndex($i);
                $base = self::basename($name);
                if ($base === null) {
                    continue;
                }
                $ext = strtolower(pathinfo($base, PATHINFO_EXTENSION));
                if (! in_array($ext, ['jpg', 'jpeg', 'png', 'webp'], true)) {
                    continue;
                }

                $stat = $zip->statIndex($i);
                $size = (int) ($stat['size'] ?? 0);
                if ($size < 1 || $size > self::MAX_FILE_BYTES) {
                    throw new OrderException("Foto \"{$base}\" terlalu besar (maks 15 MB).");
                }
                $total += $size;
                if ($total > self::MAX_TOTAL_BYTES || count($pack->files) >= self::MAX_FILES) {
                    throw new OrderException('ZIP foto terlalu besar (maks 500 foto / 80 MB).');
                }

                $key = mb_strtolower($base);
                if (isset($pack->files[$key])) {
                    $pack->ambiguous[$key] = true;

                    continue;
                }

                $target = $dir.'/'.$i.'-'.$base;
                $stream = $zip->getStream($name);
                if ($stream === false) {
                    throw new OrderException("Foto \"{$base}\" tidak bisa dibaca dari ZIP.");
                }
                $out = fopen($target, 'wb');
                if ($out === false) {
                    fclose($stream);
                    throw new OrderException('ZIP foto tidak bisa dibaca.');
                }
                stream_copy_to_stream($stream, $out);
                fclose($stream);
                fclose($out);

                if (@imagecreatefromstring((string) file_get_contents($target)) === false) {
                    throw new OrderException("File \"{$base}\" bukan gambar JPG, PNG, atau WEBP.");
                }

                $pack->files[$key] = ['path' => $target, 'name' => $base];
            }
        } catch (OrderException $e) {
            $pack->close();
            $zip->close();
            throw $e;
        }

        $zip->close();

        if ($pack->files === []) {
            $pack->close();
            throw new OrderException('ZIP tidak berisi foto JPG, PNG, atau WEBP.');
        }

        return $pack;
    }

    /**
     * @return array{path: string, name: string}|null
     */
    public function find(?string $wanted, ?string $sku, string $name): ?array
    {
        if ($wanted !== null) {
            if ($this->missing($wanted) !== null) {
                return null;
            }

            return $this->byName($wanted);
        }

        foreach ([$sku, $name] as $key) {
            if ($key === null || $key === '') {
                continue;
            }
            $hit = $this->byStem($key);
            if ($hit !== null) {
                return $hit;
            }
        }

        return null;
    }

    public function missing(?string $wanted): ?string
    {
        if ($wanted === null) {
            return null;
        }
        $base = self::basename($wanted) ?? basename(str_replace('\\', '/', $wanted));
        $key = mb_strtolower($base);
        if (isset($this->ambiguous[$key])) {
            return "Ada dua file bernama \"{$base}\" di ZIP.";
        }
        if (! isset($this->files[$key])) {
            return "Foto \"{$base}\" tidak ada di ZIP.";
        }

        return null;
    }

    public function close(): void
    {
        foreach (glob($this->dir.'/*') ?: [] as $file) {
            @unlink($file);
        }
        @rmdir($this->dir);
    }

    /** @return array{path: string, name: string} */
    private function byName(string $wanted): array
    {
        $error = $this->missing($wanted);
        if ($error !== null) {
            throw new OrderException($error);
        }
        $base = self::basename($wanted) ?? basename($wanted);
        $key = mb_strtolower($base);

        return $this->files[$key];
    }

    /** @return array{path: string, name: string}|null */
    private function byStem(string $label): ?array
    {
        $want = self::stemKey($label);
        if ($want === '') {
            return null;
        }

        $hit = null;
        foreach ($this->files as $file) {
            if (self::stemKey(pathinfo($file['name'], PATHINFO_FILENAME)) !== $want) {
                continue;
            }
            if ($hit !== null) {
                return null; // two photos fit the same SKU or name: leave it unmatched
            }
            $hit = $file;
        }

        return $hit;
    }

    private static function basename(string $path): ?string
    {
        $path = str_replace('\\', '/', $path);
        if ($path === '' || str_ends_with($path, '/')) {
            return null;
        }
        if (str_contains($path, '..') || str_starts_with($path, '/') || preg_match('#^[a-zA-Z]:/#', $path) === 1) {
            return null;
        }
        if (str_starts_with($path, '__MACOSX/') || str_contains($path, '/.')) {
            return null;
        }
        $base = basename($path);
        if ($base === '' || str_starts_with($base, '.')) {
            return null;
        }

        return $base;
    }

    private static function stemKey(string $value): string
    {
        return preg_replace('/[^a-z0-9]/', '', mb_strtolower($value)) ?? '';
    }
}
