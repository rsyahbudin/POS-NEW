#!/bin/bash
# Starts the POS print bridge. Written for the one-click installer on the Printer page:
# the address, token and node path come from config.env in this folder.
cd "$(dirname "$0")" || exit 1
[ -f config.env ] || { echo "config.env tidak ada. Jalankan installer dari halaman Printer lagi."; exit 1; }
set -a
. ./config.env
set +a

# Pick up a newer bridge from the server; keep the current one when the download fails.
curl -fsSL --max-time 15 "$PRINT_BRIDGE_URL/print-bridge/print-bridge.mjs" -o print-bridge.new && mv print-bridge.new print-bridge.mjs || rm -f print-bridge.new

# caffeinate keeps the Mac awake while the bridge runs.
exec /usr/bin/caffeinate -is "$NODE" print-bridge.mjs
