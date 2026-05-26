"""
MEACS frame parser: locate frame boundaries in binary stream.
Header sentinel: 00 fe fe 00 00; block separator: 00 da 00 00.
"""

# Magic bytes from pcap analysis
FRAME_HEADER_PREFIX = bytes([0x00, 0xFE, 0xFE, 0x00, 0x00])
BLOCK_SEPARATOR = bytes([0x00, 0xDA, 0x00, 0x00])


def parse_frames(buffer: bytes):
    """
    Scan buffer for frame boundaries. Yields (start_offset, length, payload_bytes).
    Uses FRAME_HEADER_PREFIX to find frame start; BLOCK_SEPARATOR can bound payload.
    """
    offset = 0
    while offset <= len(buffer) - len(FRAME_HEADER_PREFIX):
        idx = buffer.find(FRAME_HEADER_PREFIX, offset)
        if idx == -1:
            break
        # Find end: next header or separator, or end of buffer
        search_start = idx + len(FRAME_HEADER_PREFIX)
        end_idx = len(buffer)
        next_header = buffer.find(FRAME_HEADER_PREFIX, search_start)
        sep_idx = buffer.find(BLOCK_SEPARATOR, idx)
        if next_header != -1:
            end_idx = min(end_idx, next_header)
        if sep_idx != -1 and sep_idx > idx:
            # Include separator in this frame's length if it appears before next header
            if sep_idx < end_idx:
                end_idx = sep_idx + len(BLOCK_SEPARATOR)
        length = end_idx - idx
        yield idx, length, buffer[idx:end_idx]
        offset = end_idx


def find_frame_chunks(buffer: bytes):
    """
    Yield raw frame bytes only (no offset/length tuple).
    """
    for _offset, _length, payload in parse_frames(buffer):
        yield payload
