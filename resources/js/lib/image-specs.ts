/** Shared upload guidance for ImagePicker + server limits (KB in Laravel `max:` = MB × 1024). */

export const IMAGE_MAX_MB = 15;
/** Laravel `image|max:` value in kilobytes. */
export const IMAGE_MAX_KB = IMAGE_MAX_MB * 1024;

export type ImageSpec = {
    recommend: { w: number; h: number };
    maxMb: number;
    aspect: string;
    /** Shown under the preview: what to upload and what the server does. */
    note: string;
};

export const IMAGE_SPECS = {
    /** Menu product photo (Menu admin / setup wizard). Server → WebP ≤800px. */
    product: {
        recommend: { w: 800, h: 800 },
        maxMb: IMAGE_MAX_MB,
        aspect: 'aspect-square',
        note: `Disarankan 800 × 800 px (persegi). Maks ${IMAGE_MAX_MB} MB. Otomatis diubah ke WebP, sisi terpanjang maks 800 px.`,
    },
    /** Outlet logo on QR welcome. Server → WebP ≤800px. */
    logo: {
        recommend: { w: 512, h: 512 },
        maxMb: IMAGE_MAX_MB,
        aspect: 'aspect-square',
        note: `Disarankan 512 × 512 px (persegi, latar polos). Maks ${IMAGE_MAX_MB} MB. Otomatis diubah ke WebP, sisi terpanjang maks 800 px.`,
    },
    /** QR customer banner. Server → WebP ≤1400px. */
    banner: {
        recommend: { w: 1400, h: 600 },
        maxMb: IMAGE_MAX_MB,
        aspect: 'aspect-[7/3]',
        note: `Disarankan 1400 × 600 px (lebar ~7:3, foto interior/promo). Maks ${IMAGE_MAX_MB} MB. Otomatis diubah ke WebP, sisi terpanjang maks 1400 px.`,
    },
    /** Receipt / nota photos (belanja, kas, pengeluaran). */
    receipt: {
        recommend: { w: 1200, h: 900 },
        maxMb: IMAGE_MAX_MB,
        aspect: 'aspect-[4/3]',
        note: `Disarankan 1200 × 900 px (rasio 4:3). Maks ${IMAGE_MAX_MB} MB. Pastikan tulisan di nota terbaca.`,
    },
} as const satisfies Record<string, ImageSpec>;

export type ImageSpecKey = keyof typeof IMAGE_SPECS;
