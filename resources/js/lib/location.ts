export type Where = { lat: number; lng: number; accuracy: number };

export type Fix = { ok: true; where: Where } | { ok: false; message: string };

function read(options: PositionOptions): Promise<GeolocationPosition> {
    return new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, options),
    );
}

/**
 * The device's own position (a recent one is fine). A slow or missing GPS fix is retried with the rougher
 * network position, which indoor tablets and laptops can usually give.
 */
export async function whereAmI(): Promise<Fix> {
    if (!window.isSecureContext || !navigator.geolocation) {
        return { ok: false, message: 'Lokasi butuh koneksi aman (https).' };
    }

    try {
        const position = await read({
            enableHighAccuracy: true,
            maximumAge: 20000,
            timeout: 10000,
        }).catch((e: GeolocationPositionError) => {
            if (e.code === e.PERMISSION_DENIED) {
                throw e;
            }

            return read({ maximumAge: 60000, timeout: 15000 });
        });

        return {
            ok: true,
            where: {
                lat: position.coords.latitude,
                lng: position.coords.longitude,
                accuracy: position.coords.accuracy,
            },
        };
    } catch (e) {
        return {
            ok: false,
            message:
                (e as GeolocationPositionError).code === 1
                    ? 'Izin lokasi ditolak. iPhone/iPad: Pengaturan › Privasi › Layanan Lokasi › Safari. Android: ikon gembok di alamat › Izin › Lokasi.'
                    : 'Lokasi belum terbaca. Nyalakan GPS dan Wi-Fi, lalu tunggu sebentar.',
        };
    }
}
