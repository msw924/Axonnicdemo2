from __future__ import print_function
import sys
import time
import argparse
import serial
import serial.tools.list_ports
import random
from datetime import datetime


# Timing configuration (seconds)
PRE_PROMPT_DELAY = 5       # Wait after start pulse, before first prompt
INTER_PROMPT_DELAY = 15    # Time between prompts (pick up, hold, put down)
POST_PROMPT_DELAY = 5      # Wait after last prompt, before end pulse

OBJECTS = [
    "nothing",
    "water bottle",
    "bowl",
    "phone",
    "pen",
]


class Tee:
    def __init__(self, *files):
        self.files = files

    def write(self, obj):
        for f in self.files:
            f.write(obj)
            f.flush()

    def flush(self):
        for f in self.files:
            f.flush()


timestamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
log_filename = f"objects_session_{timestamp}.txt"
logfile = open(log_filename, "w")
sys.stdout = Tee(sys.stdout, logfile)


def build_prompt_sequence():
    """One pass through all objects in random order."""
    seq = OBJECTS.copy()
    random.shuffle(seq)
    return seq


def list_ports(verbose=False):
    ports = list(serial.tools.list_ports.comports())
    if not ports:
        print("No serial ports found.")
        return
    for p in ports:
        line = f"- {p.device}"
        if verbose:
            vid = hex(getattr(p, "vid", 0)) if getattr(p, "vid", None) else "?"
            pid = hex(getattr(p, "pid", 0)) if getattr(p, "pid", None) else "?"
            line += f" | desc='{p.description}' | hwid='{p.hwid}' | vid={vid} pid={pid}"
        print(line)


def find_arduino_port():
    ports = list(serial.tools.list_ports.comports())
    candidates = []
    for p in ports:
        dev = (p.device or "").lower()
        desc = (p.description or "").lower()
        hwid = (p.hwid or "").lower()
        if "debug-console" in dev:
            continue
        if any(k in dev for k in ("usbmodem", "usbserial")) \
           or any(k in desc for k in ("usbmodem", "usbserial")) \
           or any(k in hwid for k in ("usbmodem", "usbserial")):
            candidates.append(p.device)
    if candidates:
        for c in candidates:
            if "usbmodem" in c.lower():
                return c
        return candidates[0]
    for p in ports:
        dev = (p.device or "").lower()
        if dev.startswith("/dev/cu.") and "debug-console" not in dev:
            return p.device
    return None


def open_serial(port, baud=9600, timeout=1.0):
    ser = serial.Serial(port, baudrate=baud, timeout=timeout)
    ser.setDTR(False)
    time.sleep(0.1)
    ser.setDTR(True)
    time.sleep(2.0)
    ser.reset_input_buffer()
    ser.reset_output_buffer()
    return ser


def main():
    parser = argparse.ArgumentParser(description="Object EMG data collection — prompts: nothing, water bottle, bowl, phone, pen.")
    parser.add_argument("--list", action="store_true", help="List available serial ports and exit.")
    parser.add_argument("--verbose", action="store_true", help="Verbose listing with --list.")
    parser.add_argument("--port", type=str, help="Explicit serial port (e.g., /dev/cu.usbmodem1101).")
    parser.add_argument("--baud", type=int, default=9600, help="Baud rate (default 9600).")
    args = parser.parse_args()

    if args.list:
        list_ports(verbose=args.verbose)
        return

    port = args.port or find_arduino_port()
    if not port:
        sys.exit("Arduino not found. Run with --list, then use --port /dev/cu.usbmodem####")

    try:
        ser = open_serial(port, baud=args.baud, timeout=1.0)
        print(f"Arduino connected on {port} @ {args.baud} baud.")
    except serial.SerialException as e:
        sys.exit(f"Could not connect to {port}: {e}")

    def set_pin_high():
        ser.write(b"1")
        ser.flush()

    def set_pin_low():
        ser.write(b"0")
        ser.flush()

    def read_arduino(duration=0.25):
        end_t = time.time() + duration
        while time.time() < end_t:
            if ser.in_waiting:
                line = ser.readline().decode(errors="ignore").strip()
                if line:
                    print(f"[Arduino] {line}")
            else:
                time.sleep(0.01)

    def send_pulse(label=None):
        send_time = time.time()
        if label:
            print(f"[PC] Sending pulse ({label}) at {send_time:.6f} s")
        else:
            print(f"[PC] Sending pulse at {send_time:.6f} s")
        set_pin_high()
        time.sleep(0.5)
        set_pin_low()
        read_arduino(duration=0.25)

    print("Objects: nothing | water bottle | bowl | phone | pen")
    print(f"Each prompt lasts {INTER_PROMPT_DELAY} s — pick up the object, hold still, put it down before the next prompt.")
    print("Press Enter to run a session. Type 'q' + Enter to quit.\n")

    try:
        while True:
            user = input("> ").strip()
            if user == "q":
                break

            if user == "":
                prompts = build_prompt_sequence()

                send_pulse(label="start")

                print(f"Waiting {PRE_PROMPT_DELAY} s before first prompt...")
                time.sleep(PRE_PROMPT_DELAY)

                for i, obj in enumerate(prompts):
                    print(f"\n>>> {obj.upper()} <<<")
                    if i < len(prompts) - 1:
                        time.sleep(INTER_PROMPT_DELAY)
                    else:
                        time.sleep(INTER_PROMPT_DELAY)

                print(f"\nWaiting {POST_PROMPT_DELAY} s before end pulse...")
                time.sleep(POST_PROMPT_DELAY)

                send_pulse(label="end")

                print("Session complete. Press Enter to run again or 'q' to quit.\n")

    except KeyboardInterrupt:
        pass
    finally:
        try:
            set_pin_low()
        except Exception:
            pass
        try:
            ser.close()
        except Exception:
            pass
        print("Serial closed.")


if __name__ == "__main__":
    main()
