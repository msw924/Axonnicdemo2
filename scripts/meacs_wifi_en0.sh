#!/usr/bin/env bash
# MEACS helpers: always use Mac Wi-Fi (en0) for interface-specific checks.
# Packet capture needs sudo (Berkeley Packet Filter). Parallels VM↔device traffic
# may not appear on en0 unless the Mac is the endpoint (Wi-Fi is not promiscuous for other STAs).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
IFACE="${MEACS_WIFI_IFACE:-en0}"
PORT="${AXONNIC_MEACS_PORT:-45453}"

usage() {
  echo "Usage: MEACS_WIFI_IFACE=en0 $0 {info|scan|capture [outfile.pcapng]}"
  echo "  info    — en0 address, route to 192.168.1.4, ARP hints (Parallels often 00:1c:42:* on en0)"
  echo "  scan    — TCP connect probe 192.168.1.0/24 port $PORT (finds listeners)"
  echo "  capture — sudo tcpdump -i $IFACE tcp/udp port $PORT (you run the password)"
}

info_cmd() {
  echo "Wi-Fi interface: $IFACE"
  ipconfig getifaddr "$IFACE" 2>/dev/null || true
  echo "--- route to 192.168.1.4 (typical MEACS IP from older captures) ---"
  route get 192.168.1.4 2>/dev/null | head -8 || true
  echo "--- ARP entries on 192.168.1.0/24 ---"
  arp -a | grep -E '192\.168\.1\.' || true
}

scan_cmd() {
  echo "Scanning 192.168.1.1–254 for TCP port $PORT (parallel, ~15s) ..."
  found=0
  for i in $(seq 1 254); do
    (nc -z -G 1 "192.168.1.$i" "$PORT" 2>/dev/null && echo "TCP $PORT open: 192.168.1.$i") &
    if (( i % 40 == 0 )); then wait || true; fi
  done
  wait || true
}

capture_cmd() {
  local out="${1:-$ROOT/captures/meacs-en0-$(date +%Y%m%d-%H%M%S).pcapng}"
  mkdir -p "$(dirname "$out")"
  echo "Capturing on -i $IFACE -> $out"
  echo "Filter: tcp port $PORT or udp port $PORT"
  exec sudo tcpdump -i "$IFACE" -nn -s0 -w "$out" "tcp port $PORT or udp port $PORT"
}

case "${1:-}" in
  info) info_cmd ;;
  scan) scan_cmd ;;
  capture) capture_cmd "${2:-}" ;;
  *) usage; exit 1 ;;
esac
