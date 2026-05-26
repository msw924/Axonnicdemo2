#!/usr/bin/env bash
# Register Bonjour _meacs_02._tcp (same service type as bp / Wireshark captures) and
# run the TCP listener on AXONNIC_MEACS_PORT (default 45453). Keeps dns-sd alive for
# the lifetime of meacs_listener.py; stops both on Ctrl+C.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PORT="${AXONNIC_MEACS_PORT:-45453}"
INSTANCE="${AXONNIC_MEACS_MDNS_INSTANCE:-meacs02}"

cleanup() {
  if [[ -n "${DNS_SD_PID:-}" ]] && kill -0 "$DNS_SD_PID" 2>/dev/null; then
    kill "$DNS_SD_PID" 2>/dev/null || true
    wait "$DNS_SD_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if ! command -v dns-sd >/dev/null 2>&1; then
  echo "dns-sd not found (expected on macOS)." >&2
  exit 1
fi

echo "mDNS: registering ${INSTANCE}._meacs_02._tcp.local port ${PORT}"
dns-sd -R "$INSTANCE" _meacs_02._tcp local "$PORT" &
DNS_SD_PID=$!
sleep 0.5

IFACE="${MEACS_WIFI_IFACE:-en0}"
PRIMARY_IP="$(ipconfig getifaddr "$IFACE" 2>/dev/null || true)"
echo ""
echo "=== MEACS host (this Mac on ${IFACE}) ==="
echo "Primary Wi-Fi IP: ${PRIMARY_IP:-unknown}"
if command -v ifconfig >/dev/null 2>&1; then
  ifconfig "$IFACE" 2>/dev/null | grep 'inet ' || true
fi
echo ""
echo "This terminal stays QUIET until something opens TCP to port ${PORT}."
echo "You will only see lines after: Connected by (ip, port) ..."
echo ""
echo "If the probe never connects:"
echo "  - Same Wi-Fi/subnet as this Mac; probe powered and associated."
echo "  - System Settings → Network → Firewall: allow incoming, or turn off briefly to test."
echo "  - See whether SYNs reach this Mac (run in another terminal, restart probe):"
echo "    sudo tcpdump -i ${IFACE} -nn \"tcp port ${PORT}\""
echo "  - Self-test from this Mac to primary IP (alias .6 may not work from same host):"
echo "    nc -zv ${PRIMARY_IP:-127.0.0.1} ${PORT}"
echo ""
echo "TCP: meacs_listener.py (pass-through args: $*)"
python3 -u meacs_listener.py "$@"
