export function rupiah(amount: number | null | undefined): string {
    const n = Math.trunc(amount ?? 0);
    const sign = n < 0 ? '-' : '';

    return `${sign}Rp${Math.abs(n).toLocaleString('id-ID')}`;
}

const MONTHS = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des',
];

/** 20 Okt 2026 */
export function dateId(value: string | Date | null | undefined): string {
    if (!value) {
        return '-';
    }

    const d =
        typeof value === 'string'
            ? new Date(value.length === 10 ? `${value}T00:00:00` : value)
            : value;

    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function timeId(value: string | Date | null | undefined): string {
    if (!value) {
        return '-';
    }

    const d = typeof value === 'string' ? new Date(value) : value;

    return d.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
    });
}

/** Date and clock time down to the second, 24-hour: "21 Des 14:03:27". For logs where the exact moment matters. */
export function dateTimeSecId(value: string | Date | null | undefined): string {
    if (!value) {
        return '-';
    }

    const d = typeof value === 'string' ? new Date(value) : value;
    const two = (n: number) => String(n).padStart(2, '0');

    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

export function ageMinutes(iso: string, now: number = Date.now()): number {
    return Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
}

/** `crypto.randomUUID` needs https and Safari 15.4, so build the same v4 id by hand when it is missing. */
export function uuid(): string {
    if (typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }

    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(
        '',
    );

    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Longshift hours the way HR counts them: every full standard shift of extra hours is one more shift. */
export function longshiftText(hours: number, standard: number): string {
    const std = Math.max(1, standard);
    const shifts = Math.floor(hours / std);
    const rest = hours % std;
    if (shifts === 0) {
        return `${hours} jam`;
    }

    return `${hours} jam (${shifts} shift${rest ? ` + ${rest} jam` : ''})`;
}

/** "12:00–15:00", only the start when the end is open, nothing when no time was noted. */
export function hours(start?: string | null, end?: string | null) {
    return [start, end].filter(Boolean).join('–');
}
