"""
Compare MEACS channel-count hypotheses against one capture.

Reuses existing project helpers:
- scripts/extract_meacs_tcp_payload.py (pcap -> TCP payload bytes)
- meacs_frames.py (frame boundary parsing)
- meacs_decode.py constants (ADC scaling, metadata/header bytes)

Example:
  python3 scripts/tests/compare_meacs_channel_hypothesis.py \
    "docs/wireshark capture.pcapng"
"""

from __future__ import annotations

import argparse
import math
import statistics
import sys
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from config.env import get_meacs_port
from meacs_decode import (
    ADC_DIN,
    ADC_GAIN,
    ADC_MAX,
    PAYLOAD_METADATA_BYTES,
    SAMPLE_RATE_HZ,
)
from meacs_frames import BLOCK_SEPARATOR, FRAME_HEADER_PREFIX, parse_frames
from scripts.extract_meacs_tcp_payload import extract_tcp_stream


@dataclass
class StreamTiming:
    payload_bytes: int
    duration_s: float | None


@dataclass
class HypothesisMetrics:
    channels: int
    frames_seen: int
    frames_with_payload: int
    frames_with_samples: int
    frames_zero_remainder: int
    frames_with_remainder: int
    mean_remainder_bytes: float
    median_remainder_bytes: float
    max_remainder_bytes: int
    total_samples_per_channel: int
    total_decoded_values: int
    min_uv: float | None
    max_uv: float | None
    mean_uv: float | None
    near_zero_saturation_rate: float | None
    near_full_scale_rate: float | None
    expected_payload_bps: float
    observed_payload_bps: float | None
    payload_bps_error_pct: float | None
    score: float


def parse_channel_list(raw: str) -> list[int]:
    values: list[int] = []
    for token in raw.split(","):
        token = token.strip()
        if not token:
            continue
        value = int(token)
        if value <= 0:
            raise ValueError("Channel counts must be > 0.")
        values.append(value)
    if not values:
        raise ValueError("Provide at least one channel value.")
    return sorted(set(values))


def compute_stream_timing(
    pcap_path: Path, meacs_port: int, device_ip: str, host_ip: str
) -> StreamTiming:
    """
    Compute payload bytes and duration on the same strict/loose policy used by
    extract_meacs_tcp_payload.py. Returns duration None if <2 payload packets.
    """
    try:
        from scapy.all import IP, Raw, TCP, rdpcap
    except ImportError:
        return StreamTiming(payload_bytes=0, duration_s=None)

    packets = rdpcap(str(pcap_path))
    strict_rows: list[tuple[float, int]] = []
    loose_rows: list[tuple[float, int]] = []

    for pkt in packets:
        if not pkt.haslayer(IP) or not pkt.haslayer(TCP) or not pkt.haslayer(Raw):
            continue
        ip = pkt[IP]
        tcp = pkt[TCP]
        if int(tcp.dport) != meacs_port:
            continue
        payload_len = len(bytes(pkt[Raw].load))
        ts = float(pkt.time)
        row = (ts, payload_len)
        if str(ip.src) == device_ip and str(ip.dst) == host_ip:
            strict_rows.append(row)
        else:
            loose_rows.append(row)

    rows = strict_rows if strict_rows else loose_rows
    if not rows:
        return StreamTiming(payload_bytes=0, duration_s=None)

    payload_bytes = sum(length for _ts, length in rows)
    if len(rows) < 2:
        return StreamTiming(payload_bytes=payload_bytes, duration_s=None)

    duration_s = rows[-1][0] - rows[0][0]
    if duration_s <= 0:
        duration_s = None
    return StreamTiming(payload_bytes=payload_bytes, duration_s=duration_s)


def normalized_frame_payload(frame_bytes: bytes) -> bytes:
    payload = frame_bytes
    if payload.startswith(FRAME_HEADER_PREFIX):
        payload = payload[len(FRAME_HEADER_PREFIX) :]
    sep_idx = payload.find(BLOCK_SEPARATOR)
    if sep_idx >= 0:
        payload = payload[:sep_idx]
    if len(payload) <= PAYLOAD_METADATA_BYTES:
        return b""
    return payload[PAYLOAD_METADATA_BYTES:]


def evaluate_hypothesis(
    frame_payloads: list[bytes], channels: int, timing: StreamTiming
) -> HypothesisMetrics:
    bytes_per_timeslice = channels * 2
    uv_scale = (ADC_DIN / ADC_GAIN) / ADC_MAX * 1_000_000.0
    full_scale_uv = (ADC_DIN / ADC_GAIN) * 1_000_000.0

    frames_with_payload = 0
    frames_with_samples = 0
    remainders: list[int] = []
    total_samples_per_channel = 0
    total_decoded_values = 0

    min_uv = math.inf
    max_uv = -math.inf
    sum_uv = 0.0
    near_zero_count = 0
    near_full_count = 0

    near_zero_threshold_uv = 1.0
    near_full_threshold_uv = full_scale_uv - 1.0

    for payload in frame_payloads:
        if not payload:
            continue
        frames_with_payload += 1
        remainder = len(payload) % bytes_per_timeslice
        remainders.append(remainder)

        samples = len(payload) // bytes_per_timeslice
        if samples <= 0:
            continue
        frames_with_samples += 1
        total_samples_per_channel += samples
        use_len = samples * bytes_per_timeslice
        segment = payload[:use_len]

        for i in range(0, use_len, 2):
            raw = int.from_bytes(segment[i : i + 2], byteorder="little", signed=False)
            uv = raw * uv_scale
            if uv < min_uv:
                min_uv = uv
            if uv > max_uv:
                max_uv = uv
            if uv <= near_zero_threshold_uv:
                near_zero_count += 1
            if uv >= near_full_threshold_uv:
                near_full_count += 1
            sum_uv += uv
        total_decoded_values += samples * channels

    frames_zero_remainder = sum(1 for r in remainders if r == 0)
    frames_with_remainder = sum(1 for r in remainders if r != 0)
    mean_remainder = statistics.fmean(remainders) if remainders else 0.0
    median_remainder = statistics.median(remainders) if remainders else 0.0
    max_remainder = max(remainders) if remainders else 0

    expected_payload_bps = float(2 * channels * SAMPLE_RATE_HZ)
    observed_payload_bps: float | None = None
    payload_bps_error_pct: float | None = None
    if timing.duration_s is not None and timing.duration_s > 0:
        observed_payload_bps = timing.payload_bytes / timing.duration_s
        payload_bps_error_pct = (
            abs(observed_payload_bps - expected_payload_bps) / expected_payload_bps
        ) * 100.0

    min_uv_out = min_uv if total_decoded_values else None
    max_uv_out = max_uv if total_decoded_values else None
    mean_uv_out = (sum_uv / total_decoded_values) if total_decoded_values else None
    near_zero_rate = (
        near_zero_count / total_decoded_values if total_decoded_values else None
    )
    near_full_rate = (
        near_full_count / total_decoded_values if total_decoded_values else None
    )

    zero_ratio = (
        frames_zero_remainder / frames_with_payload if frames_with_payload else 0.0
    )
    trunc_ratio = (
        frames_with_remainder / frames_with_payload if frames_with_payload else 1.0
    )
    throughput_penalty = payload_bps_error_pct if payload_bps_error_pct is not None else 50.0

    # Higher score => better structural fit:
    # prioritize remainder fit, then throughput consistency.
    score = (
        zero_ratio * 100.0
        - mean_remainder * 3.0
        - trunc_ratio * 20.0
        - throughput_penalty
    )

    return HypothesisMetrics(
        channels=channels,
        frames_seen=len(frame_payloads),
        frames_with_payload=frames_with_payload,
        frames_with_samples=frames_with_samples,
        frames_zero_remainder=frames_zero_remainder,
        frames_with_remainder=frames_with_remainder,
        mean_remainder_bytes=mean_remainder,
        median_remainder_bytes=float(median_remainder),
        max_remainder_bytes=max_remainder,
        total_samples_per_channel=total_samples_per_channel,
        total_decoded_values=total_decoded_values,
        min_uv=min_uv_out,
        max_uv=max_uv_out,
        mean_uv=mean_uv_out,
        near_zero_saturation_rate=near_zero_rate,
        near_full_scale_rate=near_full_rate,
        expected_payload_bps=expected_payload_bps,
        observed_payload_bps=observed_payload_bps,
        payload_bps_error_pct=payload_bps_error_pct,
        score=score,
    )


def render_metrics_row(metric: HypothesisMetrics) -> str:
    observed = (
        f"{metric.observed_payload_bps:.2f}" if metric.observed_payload_bps is not None else "n/a"
    )
    error_pct = (
        f"{metric.payload_bps_error_pct:.3f}%" if metric.payload_bps_error_pct is not None else "n/a"
    )
    sat0 = (
        f"{metric.near_zero_saturation_rate * 100:.4f}%"
        if metric.near_zero_saturation_rate is not None
        else "n/a"
    )
    satf = (
        f"{metric.near_full_scale_rate * 100:.4f}%"
        if metric.near_full_scale_rate is not None
        else "n/a"
    )
    min_uv = f"{metric.min_uv:.3f}" if metric.min_uv is not None else "n/a"
    max_uv = f"{metric.max_uv:.3f}" if metric.max_uv is not None else "n/a"
    mean_uv = f"{metric.mean_uv:.3f}" if metric.mean_uv is not None else "n/a"
    return (
        f"C={metric.channels:>2} | "
        f"zero_rem={metric.frames_zero_remainder}/{metric.frames_with_payload} | "
        f"mean_rem={metric.mean_remainder_bytes:.3f} | "
        f"samples/ch={metric.total_samples_per_channel} | "
        f"bps(obs/exp)={observed}/{metric.expected_payload_bps:.2f} ({error_pct}) | "
        f"sat0={sat0} satFS={satf} | "
        f"uv[min/max/mean]={min_uv}/{max_uv}/{mean_uv} | "
        f"score={metric.score:.3f}"
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Compare 32 vs 33 channel decode fit against a MEACS pcap."
    )
    parser.add_argument("pcap_path", type=Path, help="Path to .pcap/.pcapng file")
    parser.add_argument(
        "--channels",
        default="32,33",
        help="Comma-separated channel hypotheses (default: 32,33)",
    )
    parser.add_argument(
        "--start-frame",
        type=int,
        default=1,
        help="1-based logical frame index to start analysis from (default: 1)",
    )
    parser.add_argument(
        "--device-ip",
        default="192.168.1.4",
        help="Device IP used for strict stream extraction (default: 192.168.1.4)",
    )
    parser.add_argument(
        "--host-ip",
        default="192.168.1.2",
        help="Host IP used for strict stream extraction (default: 192.168.1.2)",
    )
    args = parser.parse_args()

    channels = parse_channel_list(args.channels)
    if args.start_frame < 1:
        raise SystemExit("--start-frame must be >= 1")
    if not args.pcap_path.exists():
        raise SystemExit(f"Capture not found: {args.pcap_path}")

    stream = extract_tcp_stream(args.pcap_path)
    if not stream:
        raise SystemExit("No TCP payload extracted from capture.")

    frames = list(parse_frames(stream))
    if not frames:
        raise SystemExit("No logical MEACS frames found in extracted TCP stream.")
    if args.start_frame > len(frames):
        raise SystemExit(
            f"--start-frame {args.start_frame} exceeds available logical frames ({len(frames)})."
        )

    selected = frames[args.start_frame - 1 :]
    frame_payloads = [normalized_frame_payload(frame_bytes) for _, _, frame_bytes in selected]
    meacs_port = get_meacs_port()
    timing = compute_stream_timing(
        args.pcap_path, meacs_port=meacs_port, device_ip=args.device_ip, host_ip=args.host_ip
    )

    metrics = [evaluate_hypothesis(frame_payloads, c, timing) for c in channels]
    metrics_sorted = sorted(metrics, key=lambda m: m.score, reverse=True)
    winner = metrics_sorted[0]

    print("=== MEACS Channel Hypothesis Comparison ===")
    print(f"Capture: {args.pcap_path}")
    print(f"MEACS port: {meacs_port}")
    print(f"Logical frames in stream: {len(frames)}")
    print(
        f"Analyzed logical frame range: {args.start_frame}..{len(frames)} "
        f"(count={len(selected)})"
    )
    print(f"TCP payload bytes (selected stream policy): {timing.payload_bytes}")
    if timing.duration_s is not None:
        print(f"TCP payload duration: {timing.duration_s:.6f}s")
    else:
        print("TCP payload duration: n/a")
    print("")
    for metric in metrics_sorted:
        print(render_metrics_row(metric))
    print("")
    print(f"Best-fit hypothesis by score: C={winner.channels}")
    print(
        "Note: this ranks transport/structure fit only; it cannot prove semantic labels "
        "(e.g., which channel is AUX)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
