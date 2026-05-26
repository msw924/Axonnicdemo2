"""
Extract TCP payload bytes from a pcap/pcapng: device -> host stream on AXONNIC_MEACS_PORT.
Uses packet order (typical for Wireshark exports). Requires: pip install scapy

Usage:
  python3 scripts/extract_meacs_tcp_payload.py <capture.pcapng> [out.bin]
If out.bin omitted, writes raw bytes to stdout.

Env (optional):
  MEACS_PCAP_DEVICE_IP   default 192.168.1.4
  MEACS_PCAP_HOST_IP     default 192.168.1.2
  If no packets match those IPs, falls back to any TCP segment with dport = MEACS port.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from config.env import get_meacs_port


def extract_tcp_stream(pcap_path: Path) -> bytes:
    try:
        from scapy.all import IP, Raw, TCP, rdpcap
    except ImportError:
        print("Install scapy: pip install scapy", file=sys.stderr)
        sys.exit(1)

    meacs_port = get_meacs_port()
    dev = os.environ.get("MEACS_PCAP_DEVICE_IP", "192.168.1.4").strip()
    host = os.environ.get("MEACS_PCAP_HOST_IP", "192.168.1.2").strip()

    packets = rdpcap(str(pcap_path))
    strict: list[bytes] = []
    loose: list[bytes] = []

    for pkt in packets:
        if not pkt.haslayer(IP) or not pkt.haslayer(TCP):
            continue
        ip = pkt[IP]
        tcp = pkt[TCP]
        if tcp.dport != meacs_port or not pkt.haslayer(Raw):
            continue
        load = bytes(pkt[Raw].load)
        if ip.src == dev and ip.dst == host:
            strict.append(load)
        else:
            loose.append(load)

    chunks = strict if strict else loose
    if not chunks:
        return b""

    return b"".join(chunks)


def main() -> None:
    if len(sys.argv) < 2:
        print(
            "Usage: python3 scripts/extract_meacs_tcp_payload.py <capture.pcapng> [out.bin]",
            file=sys.stderr,
        )
        sys.exit(1)
    pcap_path = Path(sys.argv[1])
    out_path = Path(sys.argv[2]) if len(sys.argv) > 2 else None

    stream = extract_tcp_stream(pcap_path)
    msg = f"Extracted {len(stream)} bytes TCP payload (meacs port {get_meacs_port()})\n"
    if out_path is None:
        sys.stderr.write(msg)
        sys.stdout.buffer.write(stream)
    else:
        out_path.write_bytes(stream)
        print(msg.strip())
        print(f"Wrote {out_path}")


if __name__ == "__main__":
    main()
