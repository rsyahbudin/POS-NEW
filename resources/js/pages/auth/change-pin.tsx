import { Head, router, useForm } from '@inertiajs/react';
import type { FormEvent } from 'react';
import InputError from '@/components/input-error';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Spinner } from '@/components/ui/spinner';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

/** Set a personal PIN: forced right after sign-in with a temporary one, or chosen from the account menu. */
export default function ChangePin({ forced }: { forced: boolean }) {
    const form = useForm({
        current_pin: '',
        pin: '',
        pin_confirmation: '',
    });

    const ready =
        form.data.pin.length === 6 &&
        form.data.pin_confirmation === form.data.pin &&
        (forced || form.data.current_pin.length === 6);

    const submit = (e: FormEvent) => {
        e.preventDefault();
        form.put('/pin/change', {
            onFinish: () =>
                form.reset('current_pin', 'pin', 'pin_confirmation'),
        });
    };

    const field = (
        id: 'current_pin' | 'pin' | 'pin_confirmation',
        label: string,
        autoFocus = false,
    ) => (
        <div className="grid gap-2">
            <Label htmlFor={id}>{label}</Label>
            <Input
                id={id}
                type="password"
                inputMode="numeric"
                autoComplete="off"
                autoFocus={autoFocus}
                maxLength={6}
                className="h-14 text-center text-2xl tracking-[0.5em] tabular-nums"
                value={form.data[id]}
                onChange={(e) => form.setData(id, digits(e.target.value))}
            />
            <InputError message={form.errors[id]} />
        </div>
    );

    return (
        <>
            <Head title={forced ? 'Buat PIN baru' : 'Ubah PIN'} />

            <form onSubmit={submit} className="grid gap-6">
                <div className="grid gap-1 text-center">
                    <h1 className="text-xl font-semibold">
                        {forced ? 'Buat PIN pribadi' : 'Ubah PIN'}
                    </h1>
                    <p className="text-sm text-muted-foreground">
                        {forced
                            ? 'PIN yang Anda pakai tadi bersifat sementara. Pilih 6 digit yang hanya Anda yang tahu.'
                            : 'Masukkan PIN saat ini, lalu pilih 6 digit yang baru.'}
                    </p>
                </div>

                {!forced && field('current_pin', 'PIN saat ini', true)}
                {field('pin', 'PIN baru', forced)}
                {field('pin_confirmation', 'Ulangi PIN baru')}

                <p className="text-center text-xs text-muted-foreground">
                    Bukan 123456, 111111, atau urutan angka. Setelah diganti,
                    manager tidak bisa melihat PIN Anda.
                </p>

                <Button
                    type="submit"
                    className="h-12"
                    disabled={!ready || form.processing}
                >
                    {form.processing && <Spinner />}
                    Simpan PIN
                </Button>

                {!forced && (
                    <button
                        type="button"
                        className="text-sm font-medium text-muted-foreground underline-offset-4 hover:underline"
                        onClick={() => router.visit('/')}
                    >
                        Batal
                    </button>
                )}
            </form>
        </>
    );
}
