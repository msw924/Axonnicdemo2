"""
MEACS frame → sample decoder.
Decodes 32-channel uint16 LE samples from framed TCP payloads.
"""

from __future__ import annotations

# Decoding constants confirmed from MEACS specs/captures.
SAMPLE_RATE_HZ = 2048  # 2048 sps
CHANNEL_COUNT = 32     # 32-channel module

ADC_MAX = 65535.0
ADC_DIN = 2.4
ADC_GAIN = 192.0
FRAME_HEADER_PREFIX = bytes([0x00, 0xFE, 0xFE, 0x00, 0x00])
BLOCK_SEPARATOR = bytes([0x00, 0xDA, 0x00, 0x00])
# Each timeslice is 66 bytes: 32 EMG channels (64 bytes) + 1 AUX channel (2 bytes).
# Sample data begins immediately after the 5-byte frame header — no metadata prefix.
PAYLOAD_METADATA_BYTES = 0
BYTES_PER_TIMESLICE = (CHANNEL_COUNT + 1) * 2  # 66


def decode_frame(frame_bytes: bytes) -> tuple[list[list[float]], int | None]:
    """
    Decode one frame into per-channel samples and optional timestamp.
    Returns (channels, timestamp_ms_or_none).
    """
    channels = [[] for _ in range(CHANNEL_COUNT)]
    if not frame_bytes:
        return channels, None

    payload = frame_bytes
    if payload.startswith(FRAME_HEADER_PREFIX):
        payload = payload[len(FRAME_HEADER_PREFIX) :]

    sep_idx = payload.find(BLOCK_SEPARATOR)
    if sep_idx >= 0:
        payload = payload[:sep_idx]

    if len(payload) <= PAYLOAD_METADATA_BYTES:
        return channels, None
    payload = payload[PAYLOAD_METADATA_BYTES:]

    samples_per_channel = len(payload) // BYTES_PER_TIMESLICE
    if samples_per_channel <= 0:
        return channels, None

    for sample_index in range(samples_per_channel):
        base = sample_index * BYTES_PER_TIMESLICE
        for channel_index in range(CHANNEL_COUNT):
            off = base + channel_index * 2
            raw = int.from_bytes(payload[off : off + 2], byteorder="little", signed=False)
            volts = (raw / ADC_MAX) * (ADC_DIN / ADC_GAIN)
            channels[channel_index].append(volts)

    # Match .sig preprocessing by removing per-channel DC offset.
    for channel in channels:
        if not channel:
            continue
        mean_value = sum(channel) / len(channel)
        for idx in range(len(channel)):
            channel[idx] = channel[idx] - mean_value

    return channels, None
