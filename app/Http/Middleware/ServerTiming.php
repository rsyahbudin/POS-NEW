<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/**
 * Tells the browser how long the server took (Network tab, "Timing" > Server Timing) and how much of that was the
 * database, and writes requests slower than the threshold to the log. Only for signed-in people: it is a tool for
 * finding what makes a page slow, and it adds nothing but two numbers.
 */
class ServerTiming
{
    /** Milliseconds after which a request is logged as slow. */
    public const SLOW_MS = 800;

    public function handle(Request $request, Closure $next): Response
    {
        $start = defined('LARAVEL_START') ? (float) LARAVEL_START : microtime(true);
        $queries = 0;
        $dbMs = 0.0;
        DB::listen(function (QueryExecuted $q) use (&$queries, &$dbMs) {
            $queries++;
            $dbMs += $q->time;
        });

        $response = $next($request);

        if ($request->user() === null) {
            return $response;
        }
        $totalMs = (microtime(true) - $start) * 1000;
        $response->headers->set('Server-Timing', sprintf('app;dur=%.0f, db;dur=%.0f;desc="%d queries"', $totalMs, $dbMs, $queries));

        if ($totalMs >= self::SLOW_MS) {
            Log::warning('Slow request', ['route' => $request->route()?->getName() ?? $request->path(), 'method' => $request->method(), 'ms' => (int) $totalMs, 'db_ms' => (int) $dbMs, 'queries' => $queries]);
        }

        return $response;
    }
}
