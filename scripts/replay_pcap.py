"""
Single-use: read pcapng, extract TCP payloads device→laptop (192.168.1.4 → 192.168.1.2:45453),
run through frame parser. Requires: pip install scapy
Usage: python scripts/replay_pcap.py [path/to/packets.pcapng]
"""

import sys
from pathlib import Path

# Add project root for imports
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from config.env import get_meacs_port

DEVICE_IP = "192.168.1.4"
LAPTOP_IP = "192.168.1.2"


def extract_tcp_stream(pcap_path: Path) -> bytes:
    try:
        from scapy.all import IP, Raw, TCP, rdpcap
    except ImportError:
        print("Install scapy: pip install scapy", file=sys.stderr)
        sys.exit(1)

    packets = rdpcap(str(pcap_path))
    payloads = []
    for pkt in packets:
        if not pkt.haslayer(IP) or not pkt.haslayer(TCP):
            continue
        ip = pkt[IP]
        tcp = pkt[TCP]
        if ip.src != DEVICE_IP or ip.dst != LAPTOP_IP or tcp.dport != get_meacs_port():
            continue
        if pkt.haslayer(Raw):
            payloads.append(bytes(pkt[Raw].load))
    return b"".join(payloads)


def main() -> None:
    pcap_path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / "packets.pcapng"
    if not pcap_path.is_file():
        pcap_path = Path.home() / "Downloads" / "packets.pcapng"
    if not pcap_path.is_file():
        print(f"Usage: python replay_pcap.py <path-to-pcapng>", file=sys.stderr)
        print(f"Expected file not found: {pcap_path}", file=sys.stderr)
        sys.exit(1)

    from meacs_frames import parse_frames

    stream = extract_tcp_stream(pcap_path)
    print(f"Extracted {len(stream)} bytes device→laptop TCP payload")
    for i, (start, length, payload) in enumerate(parse_frames(stream)):
        print(f"Frame {i} offset={start} len={length} first16={payload[:16].hex()}")


if __name__ == "__main__":
    main()
