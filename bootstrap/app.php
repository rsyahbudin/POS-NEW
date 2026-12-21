<?php

use App\Http\Middleware\AuthenticatePrintBridge;
use App\Http\Middleware\EnsureAttendanceEnabled;
use App\Http\Middleware\EnsureKitchenEnabled;
use App\Http\Middleware\EnsurePinChanged;
use App\Http\Middleware\EnsureScheduleEnabled;
use App\Http\Middleware\EnsureStaffAccess;
use App\Http\Middleware\EnsureStaffingEnabled;
use App\Http\Middleware\HandleAppearance;
use App\Http\Middleware\HandleInertiaRequests;
use App\Http\Middleware\ServerTiming;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;
use Illuminate\Http\Request;
use Spatie\Permission\Middleware\PermissionMiddleware;
use Spatie\Permission\Middleware\RoleOrPermissionMiddleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        channels: __DIR__.'/../routes/channels.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias([
            'permission' => PermissionMiddleware::class,
            'role_or_permission' => RoleOrPermissionMiddleware::class,
            'staff' => EnsureStaffAccess::class,
            'kitchen' => EnsureKitchenEnabled::class,
            'schedule' => EnsureScheduleEnabled::class,
            'attendance' => EnsureAttendanceEnabled::class,
            'staffing' => EnsureStaffingEnabled::class,
            'print.bridge' => AuthenticatePrintBridge::class,
        ]);

        $middleware->validateCsrfTokens(except: ['webhooks/*', 'bridge/*']);

        $middleware->encryptCookies(except: ['appearance', 'sidebar_state']);

        $middleware->web(prepend: [ServerTiming::class]);

        $middleware->web(append: [
            HandleAppearance::class,
            HandleInertiaRequests::class,
            EnsurePinChanged::class,
            AddLinkHeadersForPreloadedAssets::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        // Business-rule violations surface as readable messages (422 JSON or flash for Inertia forms).
        $exceptions->render(function (DomainException $e, Request $request) {
            if ($request->expectsJson() && ! $request->header('X-Inertia')) {
                return response()->json(['message' => $e->getMessage()], 422);
            }

            return back()->with('error', $e->getMessage());
        });

        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
    })->create();
