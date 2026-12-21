<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/** Until a person has replaced the temporary PIN a manager gave them, the only things they can do are set a new one or sign out. */
class EnsurePinChanged
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->user()?->pin_must_change && ! $request->routeIs('pin.change', 'pin.update', 'logout')) {
            return $request->expectsJson() && ! $request->header('X-Inertia')
                ? response()->json(['message' => 'Ganti PIN sementara dulu.'], 423)
                : redirect()->route('pin.change');
        }

        return $next($request);
    }
}
