/**
 * One-click installers for the print bridge. Each is a small script with the server address and the token filled in:
 * run it once and the bridge starts at every boot (Windows) or login (Mac). The bridge itself and its start script are
 * downloaded from the POS server, so the installer never goes stale and the start script keeps the bridge up to date.
 */

/** A value inside single quotes for a shell script. */
const quoted = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`;

export function windowsInstaller(url: string, token: string): string {
    return [
        '@echo off',
        'setlocal enableextensions',
        'rem Pasang jembatan cetak POS. Jalankan sekali: sesudahnya jembatan hidup sendiri setiap PC menyala.',
        'net session >nul 2>&1',
        'if errorlevel 1 (',
        '  echo Meminta izin Administrator...',
        `  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"`,
        '  exit /b',
        ')',
        'set "DIR=C:\\pos-bridge"',
        `set "POSURL=${url}"`,
        `set "POSTOKEN=${token}"`,
        'set "NODE="',
        'for /f "delims=" %%i in (\'where node 2^>nul\') do if not defined NODE set "NODE=%%i"',
        'if not defined NODE if exist "%ProgramFiles%\\nodejs\\node.exe" set "NODE=%ProgramFiles%\\nodejs\\node.exe"',
        'if not defined NODE (',
        '  echo Node.js belum terpasang. Pasang Node.js LTS dari https://nodejs.org lalu jalankan file ini lagi.',
        '  start https://nodejs.org',
        '  pause',
        '  exit /b 1',
        ')',
        'if not exist "%DIR%" mkdir "%DIR%"',
        "powershell -NoProfile -Command \"try { Invoke-WebRequest -UseBasicParsing '%POSURL%/print-bridge/print-bridge.mjs' -OutFile '%DIR%\\print-bridge.mjs'; Invoke-WebRequest -UseBasicParsing '%POSURL%/print-bridge/start-print-bridge.bat' -OutFile '%DIR%\\start-print-bridge.bat' } catch { exit 1 }\"",
        'if errorlevel 1 (',
        '  echo Gagal mengunduh jembatan dari %POSURL%. Periksa internet lalu coba lagi.',
        '  pause',
        '  exit /b 1',
        ')',
        '> "%DIR%\\config.bat" echo set PRINT_BRIDGE_URL=%POSURL%',
        '>> "%DIR%\\config.bat" echo set PRINT_BRIDGE_TOKEN=%POSTOKEN%',
        '>> "%DIR%\\config.bat" echo set "NODE=%NODE%"',
        'schtasks /Create /TN "POS Print Bridge" /TR "%DIR%\\start-print-bridge.bat" /SC ONSTART /RU SYSTEM /RL HIGHEST /F',
        'if errorlevel 1 (',
        '  echo Gagal membuat tugas otomatis. Jalankan file ini sebagai Administrator.',
        '  pause',
        '  exit /b 1',
        ')',
        'schtasks /Run /TN "POS Print Bridge" >nul',
        'echo.',
        'echo Selesai. Jembatan cetak berjalan dan akan hidup sendiri setiap PC menyala.',
        'echo Cek halaman Printer di POS: status berubah menjadi Terhubung dalam beberapa detik.',
        'pause',
        '',
    ].join('\r\n');
}

export function macInstaller(url: string, token: string): string {
    return [
        '#!/bin/bash',
        '# Pasang jembatan cetak POS. Jalankan sekali: sesudahnya jembatan hidup sendiri setiap kali Mac ini login.',
        'set -e',
        `URL=${quoted(url)}`,
        `TOKEN=${quoted(token)}`,
        'DIR="$HOME/pos-bridge"',
        'LABEL="com.pos.printbridge"',
        'PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"',
        '',
        'NODE="$(command -v node || true)"',
        'if [ -z "$NODE" ]; then',
        '  for p in /opt/homebrew/bin/node /usr/local/bin/node; do',
        '    if [ -x "$p" ]; then NODE="$p"; break; fi',
        '  done',
        'fi',
        'if [ -z "$NODE" ]; then',
        '  echo "Node.js belum terpasang. Pasang Node.js LTS dari https://nodejs.org lalu jalankan file ini lagi."',
        '  open https://nodejs.org || true',
        '  exit 1',
        'fi',
        '',
        'mkdir -p "$DIR" "$HOME/Library/LaunchAgents"',
        'if ! curl -fsSL "$URL/print-bridge/print-bridge.mjs" -o "$DIR/print-bridge.mjs" || ! curl -fsSL "$URL/print-bridge/start-print-bridge.sh" -o "$DIR/start-print-bridge.sh"; then',
        '  echo "Gagal mengunduh jembatan dari $URL. Periksa internet lalu coba lagi."',
        '  exit 1',
        'fi',
        'chmod +x "$DIR/start-print-bridge.sh"',
        '',
        '( umask 077; printf "PRINT_BRIDGE_URL=%q\\nPRINT_BRIDGE_TOKEN=%q\\nNODE=%q\\n" "$URL" "$TOKEN" "$NODE" > "$DIR/config.env" )',
        '',
        'cat > "$PLIST" <<EOF',
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
        '<plist version="1.0"><dict>',
        '  <key>Label</key><string>$LABEL</string>',
        '  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$DIR/start-print-bridge.sh</string></array>',
        '  <key>RunAtLoad</key><true/>',
        '  <key>KeepAlive</key><true/>',
        '  <key>ThrottleInterval</key><integer>10</integer>',
        '  <key>StandardOutPath</key><string>$DIR/print-bridge.log</string>',
        '  <key>StandardErrorPath</key><string>$DIR/print-bridge.log</string>',
        '</dict></plist>',
        'EOF',
        '',
        'launchctl bootout "gui/$(id -u)" "$PLIST" 2>/dev/null || true',
        'launchctl bootstrap "gui/$(id -u)" "$PLIST"',
        'launchctl kickstart -k "gui/$(id -u)/$LABEL"',
        '',
        'echo',
        'echo "Selesai. Jembatan cetak berjalan dan akan hidup sendiri setiap kali Mac ini login."',
        'echo "Cek halaman Printer di POS: status berubah menjadi Terhubung dalam beberapa detik."',
        '',
    ].join('\n');
}

/** Saves text as a file through the browser. */
export function downloadText(name: string, text: string): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}
