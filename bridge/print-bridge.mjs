// Print bridge: runs on an always-on device in the cafe (mini PC, Raspberry Pi, laptop) with Node 18 or newer.
// It asks the POS server for the queued jobs of network printers and sends them to the printers by IP (raw ESC/POS, port 9100).
//
//   node print-bridge.mjs --url https://pos.example.com --token pb_xxxxx
//
// URL and token can also come from PRINT_BRIDGE_URL and PRINT_BRIDGE_TOKEN.
import net from 'node:net';
import { kitchenEscPos, receiptEscPos } from '../resources/js/lib/escpos.ts';

const arg = (name) => {
    const i = process.argv.indexOf(`--${name}`);

    return i > -1 ? process.argv[i + 1] : undefined;
};
const base = (arg('url') ?? process.env.PRINT_BRIDGE_URL ?? '').replace(
    /\/+$/,
    '',
);
const token = arg('token') ?? process.env.PRINT_BRIDGE_TOKEN ?? '';
const every = Number(arg('every') ?? 3) * 1000;

if (!base || !token) {
    console.error(
        'Pakai: node print-bridge.mjs --url https://alamat-pos --token pb_xxxxx',
    );
    process.exit(1);
}

const log = (...a) => console.log(new Date().toLocaleTimeString('id-ID'), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, path, body, timeoutMs = 15000) {
    const res = await fetch(`${base}/bridge/print/${path}`, {
        method,
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 401) {
        throw new Error(
            'Token ditolak server. Buat token baru di Pengaturan > Printer.',
        );
    }

    if (!res.ok) {
        throw new Error(`Server membalas ${res.status}`);
    }

    return res.json();
}

/** ESC/POS text is single-byte; anything outside it would print as garbage, so show a question mark instead. */
const bytes = (parts) =>
    Buffer.from(parts.join('').replace(/[^\x00-\xff]/g, '?'), 'latin1');

function send(host, port, data) {
    return new Promise((resolve, reject) => {
        const socket = net.connect({ host, port });
        // an off or unplugged printer must fail fast: every second here is a second the next ticket waits
        socket.setTimeout(4000, () =>
            socket.destroy(new Error('Printer tidak merespons (timeout).')),
        );
        socket.once('error', (e) =>
            reject(
                new Error(
                    `Tidak bisa terhubung ke ${host}:${port} (${e.code ?? e.message})`,
                ),
            ),
        );
        socket.once('connect', () => socket.end(data, () => resolve()));
        socket.once('close', () => resolve());
    });
}

async function print(job) {
    const { printer, payload } = job;
    const render = job.kind === 'ticket' ? kitchenEscPos : receiptEscPos;
    const copies = Math.max(1, Number(payload.copies ?? 1));
    const data = bytes(
        Array.from({ length: copies }, () =>
            render(payload, printer.paper_width),
        ).flat(),
    );
    let last;

    for (let attempt = 1; attempt <= 2; attempt++) {
        try {
            await send(printer.host, printer.port, data);

            return;
        } catch (e) {
            last = e;
            await sleep(300);
        }
    }

    throw last;
}

/** Prints one job and reports the result without holding up the next job. */
async function serve(job, reports) {
    try {
        await print(job);
        reports.push(
            call('POST', `jobs/${job.id}/done`, { ok: true }).catch((e) =>
                log('Gagal melapor ke server:', e.message),
            ),
        );
        log(`OK   ${job.printer.name}: ${job.kind} ${job.reference ?? ''}`);
    } catch (e) {
        reports.push(
            call('POST', `jobs/${job.id}/done`, {
                ok: false,
                error: String(e.message).slice(0, 190),
            }).catch((err) => log('Gagal melapor ke server:', err.message)),
        );
        log(`GAGAL ${job.printer.name}: ${e.message}`);
    }
}

/**
 * One round: ask for jobs (the server holds the request until a job exists, so a ticket is picked up the moment it is
 * made), then print. Printers work side by side, so a slow or off printer never delays the others.
 * Returns the number of jobs handled, or -1 when the server could not be reached.
 */
async function tick() {
    try {
        const { jobs } = await call('GET', 'jobs?wait=20', undefined, 35000);
        const byPrinter = new Map();

        for (const job of jobs) {
            byPrinter.set(job.printer.id, [
                ...(byPrinter.get(job.printer.id) ?? []),
                job,
            ]);
        }

        const reports = [];

        await Promise.all(
            [...byPrinter.values()].map(async (queue) => {
                for (const job of queue) {
                    await serve(job, reports);
                }
            }),
        );
        await Promise.all(reports);

        return jobs.length;
    } catch (e) {
        log('Server tidak terjangkau:', e.message);

        if (String(e.message).startsWith('Token ditolak')) {
            process.exit(2);
        }

        return -1;
    }
}

log(`Jembatan cetak aktif. Server: ${base}, cetakan diambil seketika.`);

for (;;) {
    const started = Date.now();
    const handled = await tick();

    if (handled < 0) {
        await sleep(every); // server unreachable: wait before trying again
    } else if (handled === 0 && Date.now() - started < 1000) {
        await sleep(1000 - (Date.now() - started)); // an older server answers at once: ask once a second
    }
}
