"""
MEACS TCP listener: bind, handshake (0x81/82/85/80), then read framed stream.
Optional frame capture to captures/ with N frames.

Accepts multiple concurrent TCP connections (EMG + AUX per probe, multiple probes),
same model as app-ts/src/server.ts.
"""

import argparse
import itertools
import socket
import sys
import threading
import time
from pathlib import Path

from config.env import (
    get_capture_dir,
    get_handshake_timeout_sec,
    get_meacs_port,
    get_recv_size,
)
from meacs_frames import parse_frames


def recv_until_token(conn: socket.socket, timeout: float, token: bytes) -> bytes:
    """
    Read handshake bytes until the expected token appears or timeout expires.

    MEACS handshake responses seen in pcap are binary 6-byte chunks with NUL
    padding (not newline-terminated), so token search is more robust than
    waiting for '\\n' / '\\r'.
    """
    start = time.monotonic()
    buf = b""
    conn.settimeout(timeout)
    while True:
        try:
            chunk = conn.recv(256)
        except socket.timeout:
            if token in buf:
                return buf
            raise TimeoutError("Handshake recv timeout")
        if not chunk:
            raise ConnectionError("Connection closed during handshake")
        buf += chunk
        if token in buf:
            return buf
        if time.monotonic() - start >= timeout:
            raise TimeoutError("Handshake recv timeout")


def handshake(conn: socket.socket, verbose: bool) -> None:
    def log(msg: str) -> None:
        if verbose:
            print(msg)

    # Step 1: 0x81 -> M02DA1
    conn.sendall(b"\x81")
    data = recv_until_token(conn, float(get_handshake_timeout_sec()), b"M02DA")
    log(f"Step 1 recv: {data!r} {data.hex()}")
    if not data.startswith(b"M02DA"):
        print(f"WARNING: expected MEACS id M02DA* token, got {data!r}", file=sys.stderr)

    # Step 2: 0x82 -> 0.5.5a
    conn.sendall(b"\x82")
    data = recv_until_token(conn, float(get_handshake_timeout_sec()), b"0.5.5a")
    log(f"Step 2 recv: {data!r} {data.hex()}")
    if b"0.5.5a" not in data:
        print(f"WARNING: expected 0.5.5a, got {data!r}", file=sys.stderr)

    # Step 3: 0x85 -> 0x11 (binary byte in captures; some stacks may send ASCII "11")
    conn.sendall(b"\x85")
    data = recv_until_token(conn, float(get_handshake_timeout_sec()), b"\x11")
    log(f"Step 3 recv: {data!r} {data.hex()}")
    if b"\x11" not in data and b"11" not in data:
        print(f"WARNING: expected 0x11 token, got {data!r}", file=sys.stderr)

    # Step 4: 0x80
    conn.sendall(b"\x80")
    log("Handshake complete, streaming.")


_conn_ids = itertools.count(0)
_conn_lock = threading.Lock()


def _next_conn_id() -> int:
    with _conn_lock:
        return next(_conn_ids)


def serve_client(
    conn: socket.socket,
    addr: tuple,
    cid: int,
    capture_frames: int | None,
    capture_dir: Path,
    verbose: bool,
) -> None:
    try:
        handshake(conn, verbose)
    except (TimeoutError, ConnectionError) as e:
        print(f"[conn {cid}] Handshake failed: {e}", file=sys.stderr)
        return
    finally:
        conn.settimeout(None)

    stream_buffer = b""
    frames_captured = 0
    capture_dir.mkdir(parents=True, exist_ok=True)

    while True:
        try:
            data = conn.recv(get_recv_size())
        except (ConnectionResetError, BrokenPipeError):
            print(f"[conn {cid}] Disconnected (reset)")
            break
        if not data:
            print(f"[conn {cid}] Disconnected")
            break

        if capture_frames is not None:
            stream_buffer += data
            for start, length, payload in parse_frames(stream_buffer):
                if frames_captured >= capture_frames:
                    break
                frame_hex = payload[:16].hex()
                print(f"[conn {cid}] Frame {frames_captured} len={length} first16={frame_hex}")
                out_path = capture_dir / f"conn{cid}_frame_{frames_captured:04d}.bin"
                out_path.write_bytes(payload)
                frames_captured += 1
            if frames_captured >= capture_frames:
                print(f"[conn {cid}] Captured {capture_frames} frames to {capture_dir}")
                break
            if len(stream_buffer) > get_recv_size() * 2:
                last_header = stream_buffer.rfind(b"\x00\xfe\xfe\x00\x00")
                if last_header >= 0:
                    stream_buffer = stream_buffer[last_header:]
                else:
                    stream_buffer = stream_buffer[-len(b"\x00\xfe\xfe\x00\x00") - 100 :]
        else:
            if verbose:
                print(f"[conn {cid}] RX", len(data), data[:32].hex())


def run_listener(port: int, capture_frames: int | None, capture_dir: Path, verbose: bool) -> None:
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("0.0.0.0", port))
    server.listen(32)
    print(f"Listening on 0.0.0.0:{port} (multi-connection) ...")

    while True:
        conn, addr = server.accept()
        cid = _next_conn_id()
        print(f"Connected by {addr} -> conn {cid}", flush=True)
        t = threading.Thread(
            target=lambda: _client_wrapper(conn, addr, cid, capture_frames, capture_dir, verbose),
            daemon=True,
        )
        t.start()


def _client_wrapper(
    conn: socket.socket,
    addr: tuple,
    cid: int,
    capture_frames: int | None,
    capture_dir: Path,
    verbose: bool,
) -> None:
    try:
        serve_client(conn, addr, cid, capture_frames, capture_dir, verbose)
    finally:
        try:
            conn.close()
        except OSError:
            pass


def main() -> None:
    default_port = get_meacs_port()
    default_capture_dir = get_capture_dir()
    parser = argparse.ArgumentParser(description="MEACS TCP listener")
    parser.add_argument("--port", type=int, default=default_port, help=f"Listen port (default from AXONNIC_MEACS_PORT or {default_port})")
    parser.add_argument("--capture-frames", type=int, default=None, metavar="N", help="Capture first N frames to capture dir")
    parser.add_argument("--capture-dir", type=Path, default=default_capture_dir, help="Directory for captured frames")
    parser.add_argument("--verbose", "-v", action="store_true", help="Verbose logging")
    args = parser.parse_args()
    run_listener(args.port, args.capture_frames, args.capture_dir, args.verbose)


if __name__ == "__main__":
    main()
