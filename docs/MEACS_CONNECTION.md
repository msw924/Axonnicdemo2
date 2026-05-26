# Connecting the MEACS device to Axonnic

MEACS is a wireless HD-sEMG system from [ReC Bioengineering](https://recbioengineering.com/) (spin-off from Politecnico di Torino). Public pages describe the product; **TCP host/port and handshake bytes in this repo come from captured traffic and experiments**, not from a published OEM socket spec. For LED patterns (e.g. flashing) and Wi‑Fi provisioning steps, use **ReC’s manual or support** if anything below does not match your firmware.

## Evidence: who connects to whom (TCP client vs server)

**[`docs/oldBP/`](../docs/oldBP/) does not document TCP behavior.** What ships there is: `bp_changelog.txt` (features and bugs — Sensor Units, MEACS settings, “Re‑Init Connection”, “unknown Sensor Unit **connection**” dialog), MATLAB **offline** `.sig` viewers (file I/O only), USB CDC driver INF files, and license text. There is **no** oldBP readme that states port numbers, handshake bytes, or whether the PC or the MEACS opens the socket.

| Source | What it actually shows |
|--------|-------------------------|
| **bp app UI (LISiN software, not a file in `docs/oldBP`)** | Log lines such as **“New client connected: M02DA1_EMG”**. In normal TCP terminology, the side that **accepted** the connection is the **server**; the remote side that opened it is the **client** — here, the sensor unit name appears as the **client**. That supports “MEACS connects to the PC,” not the other way around. |
| **`docs/oldBP/documentation/bp_changelog.txt`** | Indirect only: e.g. v0.3.1c “fast **reconnection** … when a SU disconnects”, v0.2.6f “unknown Sensor Unit **connection** dialog” — implies a connection-oriented link between SU and host, not which direction opens TCP. |
| **Packet capture (e.g. `scripts/replay_pcap.py`, your own `.pcapng`)** | Strong technical proof if you inspect the **SYN**: it should originate from the **device** toward the **host:45453** if the device is the TCP client. |
| **`app-ts` / `meacs_listener.py`** | **Not** primary evidence — those files implement what we are testing; they should not be cited as proof that the protocol works that way. |

**Bottom line:** The claim that **the MEACS initiates TCP to the host** is supported by **bp’s own log wording** (“New client connected”) and by **pcap SYN direction**, not by the MATLAB/changelog files in `docs/oldBP` alone.

### Packet capture (Wireshark on Windows / bp host) — confirmed

One recorded session (bp in Parallels **`192.168.1.2`**, MEACS **`192.168.1.4`** on the same `/24`):

| What | Frames (your export) | Reading |
|------|----------------------|---------|
| MEACS gets an address | DHCP ~122–127 | `.4` comes online on the LAN. |
| ARP | 132–133 | `.4` asks who-has **`192.168.1.2`**; reply is the **Parallels** NIC (`00:1c:42:5f:ec:fd`). |
| **TCP SYN** | **134** | **`192.168.1.4:62484 → 192.168.1.2:45453 [SYN]`** — the **first** segment is from the **device** to **`…:45453`** on the **bp PC**. So **MEACS = TCP client**, **host = TCP server**. |
| 3-way handshake | 135–136 | SYN-ACK from `.2:45453`, ACK from `.4`. |
| Short PSH bursts | 137–146 | Small lengths (handshake bytes `0x81`…`0x80` and replies). |
| Stream payload | 147+ | Large **PSH,ACK** **`.4 → .2:45453`** — EMG stream **device → PC**. |

**mDNS (same capture):** **`192.168.1.2`** multicasts **responses** for **`_meacs_02._tcp.local`** with **SRV** **`0 0 45453`** and target host **`…ARSHPATANKA9DDF.local`** (e.g. frames 32, 54, 67, 131). The device at **`.4`** queries **`_meacs_02._tcp`** (e.g. 130); **`.2`** answers with **A / SRV** so the probe can find **who** offers port **45453**. **Discovery** is mDNS; the **data path** is still **TCP** to **45453**. **`192.168.1.3`** (Mac) also appears querying **`_meacs_02._tcp`** (e.g. 87–88), consistent with Bonjour browsing or Axonnic’s optional mDNS advertise.

## How this project expects the link to work

1. **Treat the MEACS as the TCP client** (it opens the connection to your computer). The **host listens**; you do not dial the MEACS for the live stream path described here. Rationale is in **Evidence: who connects to whom** above — not from `docs/oldBP` text files alone.
2. **Same LAN:** The Mac’s **Wi‑Fi** interface must be on the **same subnet** as the MEACS Wi‑Fi / access point (e.g. both `192.168.1.x`). USB phone tethering can stay **above** Wi‑Fi in **Network → Set Service Order** so internet uses the phone while `192.168.1.0/24` still goes out **Wi‑Fi** (see earlier dual-homing notes).
3. **Port:** TCP **`45453`** by default (`AXONNIC_MEACS_PORT` in `.env`). The app binds TCP to **`0.0.0.0`**, so anything on your LAN (including Wi‑Fi) that opens a TCP connection to your Mac’s Wi‑Fi IP and this port is accepted—no extra “Wi‑Fi only” switch is required. **UDP:** With **`AXONNIC_MEACS_UDP_LISTEN=true`** (default in app-ts), a **UDP** socket is also bound to the **same port number**, so **subnet broadcasts** and **UDP unicasts** to `*:45453` are logged to the console and the last few appear under **`udpBeacons`** in **`GET /api/status`**. The MEACS byte stream in this repo is still **TCP** after handshake; UDP is only for discovery/diagnosis if your hardware sends beacons.
4. **Target address on the device:** The device must be configured to connect to your Mac’s **Wi‑Fi IP** (not `127.0.0.1`). On the Mac, run:

   ```bash
   ipconfig getifaddr en0
   ```

   Use that address plus port `45453` wherever the MEACS UI / config asks for host/server/IP (wording varies by vendor software).

5. **Start the listener before or as the device tries to connect:**

   ```bash
   cd app-ts && npm run dev
   ```

   Or Python:

   ```bash
   python3 meacs_listener.py --verbose
   ```

   You should see `MEACS TCP listening on 0.0.0.0:45453` (or `Listening on 0.0.0.0:45453`).

6. **Handshake (what the code implements):** After connect, the host sends `0x81` → device replies with a line starting with **`M02DA1`**; then `0x82` → line containing **`0.5.5a`**; then `0x85` → **`11`** or **`0x11`**; then host sends **`0x80`** and binary frames follow. See `meacs_listener.py` and `app-ts/src/server.ts`.

## TS app load vs Live data (verified behavior)

This section clarifies one common ambiguity: **starting the backend process** vs **opening the frontend page**.

- Backend startup path is in `app-ts/src/server.ts`: `main()` starts TCP listener, optional UDP listener, mDNS probe/advertise, inference loop, and HTTP server.
- Frontend Live view is in `app-ts/frontend/src/pages/LivePage.tsx`: it polls `/api/status` and displays `movement`, `confidence`, and `status`.
- Dev frontend proxy is in `app-ts/frontend/vite.config.ts`: `/api` is proxied to `127.0.0.1:${AXONNIC_WEB_PORT}`.

### Expected outcomes matrix

| Scenario | Command(s) | Expected result |
|----------|------------|-----------------|
| Backend started (`app-ts`) | `cd app-ts && npm run dev` | Console shows `MEACS TCP listening on 0.0.0.0:45453` and `Web UI: http://127.0.0.1:<AXONNIC_WEB_PORT>`. Listeners are active. |
| Frontend opened with backend running | `cd app-ts/frontend && npm run dev` then open `/live` | `/api/status` succeeds through Vite proxy; Live page updates movement/confidence/status. |
| Frontend only (backend not running) | `cd app-ts/frontend && npm run dev` | Vite logs proxy errors like `connect ECONNREFUSED 127.0.0.1:<AXONNIC_WEB_PORT>`. No listener process is started by page load. |

### Quick verification commands

```bash
# Backend up check (from any shell)
curl -sS http://127.0.0.1:5050/api/status

# Frontend-only failure check (when backend is down, through Vite dev server)
curl -sS http://127.0.0.1:5174/api/status
```

## Same TCP server role as bp (no extra “dial the MEACS” step)

**bp (vendor app, referred to by me as oldBP) accepts connections from sensor units** — consistent with its log line **“New client connected”** and with treating the PC as TCP **server**. Axonnic mirrors that: bind **`0.0.0.0:45453`**, `accept()`, then handshake. That does **not** add new proof; it follows the same model.
set
The practical gap is **which IP the probe targets**, not missing a second “MEACS server” in code. If the probe is configured for `192.168.1.6`, traffic goes to `.6`; if for `192.168.1.3`, to `.3`.

## How to change where the MEACS sends data (target IP)

There is **no separate “connect to MEACS” API in this repo** that overrides the device’s configured target; that lives on the **device or vendor tooling**. Practical options:

1. **ReC / MEACS documentation or support** — Ask for steps to set the **host IP** (or “PC IP”, “server address”) for streaming. Wording varies; it may be on-device (web UI, app), via USB serial, or through bp if the vendor exposed it there.

2. **bp “MEACS” / Sensor Unit settings (firmware-dependent)** — The bp changelog (v0.3.5a) mentions **“Sensor Unit specific settings for Meacs”** and a **Meacs settings Hardware interface** for **MEACS FW > 0.5.5a**. In bp, explore **Settings → Hardware Settings** (and any **Device** / **Meacs** tabs or per–sensor-unit dialogs). Exact labels are not documented in this repo; look for fields related to **network**, **IP**, or **streaming host**.

3. **Run Axonnic inside the same host the device already targets** — If the probe is fixed on `192.168.1.6`, run **`npm run dev`** / `meacs_listener.py` **on the Windows VM** (or any machine that owns that IP) so the listener and the configured destination match.

4. **IP alias on the Mac (workaround)** — If you cannot change the device, make the Mac **also own** the IP the probe dials (see **Connection attempt log** below); then the existing listener receives those connections. Requires `sudo` and no second host using the same IP.

## macOS Firewall

If the device never completes TCP but the listener is running, **System Settings → Network → Firewall** may be blocking **Node** (or **Python**) the first time it listens. Allow **incoming** for that app when prompted, or temporarily test with firewall off to confirm.

## Web UI port

If port **5000** is taken (often by **AirPlay Receiver** / ControlCenter), set e.g. `AXONNIC_WEB_PORT=5050` in `.env` and open `http://127.0.0.1:5050`. The MEACS TCP port stays **`45453`** unless you change `AXONNIC_MEACS_PORT`.

## Verify without hardware

Replay a capture:

```bash
pip install scapy
python scripts/replay_pcap.py /path/to/packets.pcapng
```

## Reference IPs from an older capture

`scripts/replay_pcap.py` used **device `192.168.1.4`** → **laptop `192.168.1.2:45453`**. Your addresses may differ; always use `ipconfig getifaddr en0` for the laptop.

## Parallels (Windows bp app) vs Axonnic on the Mac

If the official **bp** app runs in **Windows on Parallels** and shows `M02DA1_EMG` / `M02DA2` / `M02DA1_AUX1` connected, the **TCP streams usually run between the MEACS hardware and the Windows VM** on the same Wi‑Fi LAN. That traffic is **not guaranteed to show up** in a capture on the **Mac’s** `en0`, because Wi‑Fi access points normally deliver **unicast only to the intended STA**—your Mac is not in the path unless it is the client or server.

To work **from the Mac host** with this repo:

- Point the MEACS side at the **Mac’s Wi‑Fi IP** (`ipconfig getifaddr en0`) and port **45453**, **or**
- Run **Axonnic / Node** inside the VM and treat Windows as the host, **or**
- Record on **Windows** (Wireshark on the Parallels adapter) if you only need a trace.

## Wi‑Fi-only terminal helpers (`en0`)

Script **[`scripts/meacs_wifi_en0.sh`](../scripts/meacs_wifi_en0.sh)** defaults to **`MEACS_WIFI_IFACE=en0`**:

```bash
./scripts/meacs_wifi_en0.sh info     # en0 IP, route to 192.168.1.4, ARP on 192.168.1.0/24
./scripts/meacs_wifi_en0.sh scan     # finds hosts accepting TCP AXONNIC_MEACS_PORT (default 45453)
./scripts/meacs_wifi_en0.sh capture  # sudo tcpdump -i en0 … (writes captures/meacs-en0-*.pcapng)
```

`capture` needs **sudo**; run it in your own Terminal so you can enter a password. You will mainly see port **45453** packets **to or from the Mac**; VM↔device flows may be empty on `en0` for the reason above.

## Watching MEACS connect to bp on Parallels (Wireshark)

To **see the real connection** (SYN direction, handshake, payload), capture **on the same machine that runs bp** — i.e. **inside the Windows VM**, not only on the Mac.

**Why not only Mac `en0`?** Wi‑Fi normally delivers **unicast** to the intended station. Traffic between the MEACS and the Parallels VM may **never hit the Mac’s Wi‑Fi capture** if the Mac is not the endpoint. A Mac `tcpdump` is still useful when MEACS targets the **Mac’s IP**; it is often **empty or partial** for MEACS↔VM only.

### Wireshark inside Windows (Parallels) — recommended

1. Install **Wireshark for Windows** in the VM: [wireshark.org](https://www.wireshark.org/).
2. Start **bp**, get MEACS connected (or use **Settings → Re‑Init Connection** after capture starts).
3. Wireshark → choose the **live** interface that carries your LAN (in bridged mode this is often named like **Ethernet** or **Wi‑Fi**; pick the one whose IPv4 matches the VM, e.g. `192.168.1.x`).
4. **Display filter:** `tcp.port == 45453`
5. Start capture; reconnect MEACS if needed. You should see **multiple TCP sessions** if EMG + AUX (and multiple probes) each use their own connection.
6. **Who is the TCP client?** Select the **first packet of a new flow** (SYN, no ACK). The **source IP** should be the **MEACS** side; the **destination** is the **VM** (bp host) on port **45453**.
7. **Follow stream:** Right‑click a packet → **Follow → TCP Stream** to see text handshake lines then binary data (same bytes the Python/Node listeners expect after `0x80`).
8. **File → Save As** → `.pcapng`; copy to the Mac repo if you want **`python scripts/replay_pcap.py …`** for offline tests.

### Mac `tcpdump` (when MEACS targets the Mac)

Use when the device streams to the **Mac’s** Wi‑Fi IP (or you use the **IP alias** so `.6` lands on the Mac):

```bash
./scripts/meacs_wifi_en0.sh capture
# or explicit:
# sudo tcpdump -i en0 -nn -s0 -w captures/meacs-en0-manual.pcapng 'tcp port 45453 or udp port 45453'
```

---

## Multi-probe connection architecture (observed from bp)

From the bp Hardware Settings dialog and log window (observed 2026-04-05), the MEACS system connects as **multiple independent sensor units**, each opening its own TCP connection to the host:

**Probe naming convention:** `M02DA{n}` where `n` is the probe number (e.g. `M02DA1`, `M02DA2`). A third probe `M02BE4` was also registered in the bp sensor unit list.

**Each probe registers two separate connections:**

| Connection | Device Type in bp | Channels | Purpose |
|------------|-------------------|----------|---------|
| `M02DA1_EMG` | `Meacs_EMG` | 32 EMG | Electromyography grid data |
| `M02DA1_AUX1` | `Meacs_AUX1` | 1 AUX | Trigger / auxiliary signal |

With 2 probes active, bp's log window showed **4 incoming connections**: `M02DA1_EMG`, `M02DA1_AUX1`, `M02DA2`, `M02DA2_AUX1`.

**Sensor unit registration:** bp maintains a whitelist of known sensor units in **Settings -> Hardware Settings -> Sensor Units**. If a probe connects with a name not in this list, bp shows a warning: *"An unknow Sensor Unit (M02DA2_EMG) has been connect. Add it to the Sensor Unit list into the Hardware Settings menu."* The probe will show flat traces until registered. The Name field must **exactly match** what the device reports (e.g. `M02DA2_EMG`, not `M02DA2`).

**Handshake identification:** The handshake step 1 reply (after host sends `0x81`) identifies which probe is connecting. The reply line starts with the probe ID (e.g. `M02DA1` or `M02DA2`). This means Axonnic should parse the step 1 reply to determine which probe and stream type (EMG vs AUX) has connected, rather than assuming a single device.

**Implications for Axonnic:** The TCP listener should be prepared to accept **multiple simultaneous connections** (at least 2 per probe -- EMG + AUX). The current `server.ts` handles one connection at a time; this will need to be extended for multi-probe support.

## Connection attempt log (2026-04-05)

This section records the actual connection attempts made between Axonnic and the MEACS hardware, to document what works and what doesn't for future reference.

**Network setup:**
- Mac (Axonnic host): `192.168.1.3` on `en0` (Wi-Fi)
- Parallels VM (bp host): `192.168.1.6` (bridged via Parallels to same Wi-Fi LAN)
- MEACS probes: DA1 and DA2, connecting over Wi-Fi to the `192.168.1.0/24` subnet

**Key finding: the MEACS device has a hardcoded target IP.**

The device does not broadcast/discover a listener. It connects outbound to a **specific IP:port** that was previously configured (via bp's Hardware Settings or the device's own config interface). In this setup, the probes were configured to connect to `192.168.1.6:45453` (the Parallels VM running bp).

**What was tried:**

1. **Listening on the Mac at `0.0.0.0:45453`** -- Multiple attempts with `meacs_listener.py` on `192.168.1.3`, timeouts from 10s to 180s. No inbound TCP from the MEACS device. The listener was reachable (verified by local connections) but the device never connected because it targets `.6`, not `.3`.

2. **Probing the VM's ports from the Mac** -- TCP scans of `192.168.1.6` on ports 45453, 45455, 45456 showed cycling between `TIMEOUT`, `ERR64` (EHOSTDOWN), and `UNREACH`. bp is the **TCP server** (listener) for the stream; the MEACS is the **client**. Scans from the Mac to the VM are inconclusive for proving where bp listens (firewall, bridged networking, timing). The important point for Axonnic on the Mac is still: **unicast** traffic to `.6` is delivered to the VM, not to `.3`.

3. **Listening on the Mac after stopping bp** -- With bp closed and the VM paused, the listener on `192.168.1.3:45453` still received no connections. The MEACS device continued trying to reach `192.168.1.6` (its configured target) which was now unreachable.

4. **mDNS on the Mac** — A quick `dns-sd -B _meacs_02._tcp local` on the **Mac** once showed no usable advertisements (timing/interface). A **Wireshark capture on the Windows bp host** shows **`192.168.1.2`** **does** respond on **`_meacs_02._tcp.local`** with **SRV port 45453**, and **`192.168.1.4`** queries that service before TCP (see **Packet capture (Wireshark on Windows / bp host) — confirmed** above). mDNS is for **discovery**; the stream is still **TCP**.

**What would work (not yet tested):**

To make the MEACS connect to Axonnic on the Mac without reconfiguring the device firmware, add the VM's IP as an alias on the Mac's **Wi‑Fi** interface only so the Mac answers TCP connections destined for `192.168.1.6`.

**Use Wi‑Fi (`en0`), not USB tether / Ethernet.** On this Mac, `networksetup -listallhardwareports` maps **Wi‑Fi → `en0`**. Your MEACS subnet address should appear on `en0` (e.g. `192.168.1.3`). Do **not** add the alias to `en7` (iPhone USB) or random `bridge*` interfaces unless you know that path carries MEACS traffic.

**Before:** Pause or shut down the Parallels VM so **nothing else** on the LAN claims `192.168.1.6` (avoids an IP conflict).

**Add the alias (run in Terminal — needs your password):**

```bash
# Optional: confirm Wi-Fi is en0
networksetup -listallhardwareports | grep -A1 "Wi-Fi"

# Add secondary address on Wi-Fi only (replace 192.168.1.6 if your VM used a different IP)
sudo ifconfig en0 alias 192.168.1.6 netmask 255.255.255.0

# You should see two inet lines on en0: your normal Wi-Fi IP and 192.168.1.6
ifconfig en0 | grep inet
```

**Start the listener** (binds `0.0.0.0`, so it accepts connections to both `.3` and `.6`):

```bash
cd /path/to/Axonnic && python3 meacs_listener.py --verbose
# or: cd app-ts && npm run dev
```

**Remove the alias when done (undo):**

```bash
sudo ifconfig en0 -alias 192.168.1.6
```

Verify removal: `ifconfig en0 | grep inet` — only your primary Wi‑Fi address should remain.

If `sudo ifconfig en0 -alias …` errors, check `man ifconfig` on your macOS version; the remove form is `-alias` followed by the address on current macOS.

With the alias active and no conflicting VM, the MEACS TCP SYN to `192.168.1.6:45453` is handled by the Mac’s Wi‑Fi stack and delivered to the listener.

**Alternative: reconfigure the MEACS target IP.** If the device has a configuration interface (via bp's Hardware Settings or a web UI on the device), change the target IP to `192.168.1.3` (the Mac's en0 address). This is the cleanest long-term solution but requires knowing how to access the device's network settings.

---

## MEACS hardware signal parameters

These values come from the official **bp** MATLAB viewer scripts shipped with the device (see [`docs/oldBP/examples/`](../docs/oldBP/examples/)). They are the ground-truth ADC/front-end settings used by every version of the viewer (v0.5 through v0.7.0a, 2014-2022).

| Parameter | Value | Notes |
|-----------|-------|-------|
| ADC resolution | **16 bit** | `adcRes = 16` |
| ADC dynamic range | **2.4 V** | `din = 2.4` |
| Front-end gain | **192 V/V** | `gain = 192` |
| Sampling frequency | **2048 Hz** | `fs = 2048` (nominal; Axonnic's `live-demo-sig.ts` uses measured `2049.122 Hz`) |
| Max ADC level | **65 535** | `2^16 - 1` |
| Sample encoding | **uint16, little-endian** | `fread(fh, 'uint16', 0, 'l')` |

**Conversion to Volts RTI (Referred To Input):**

```
V_rti = ((raw_uint16 / 65535) * 2.4) / 192
```

After conversion, DC offset is removed per channel by subtracting the channel mean. This matches what `app-ts/src/live-demo-sig.ts` implements for `.sig` file playback.

## Electrode grid mapping

The MEACS system has a **32-electrode HD-sEMG grid** arranged as **4 columns x 8 rows**. The bp MATLAB viewers define two physical-to-channel mapping layouts. Which one to use depends on the electrode array orientation on the skin.

**Layout A** (4 col x 8 row -- used in `meacsSignalViewer_32ch.m` and `meacsSignalsViewer_33ch_splitted_files.m`):

```
Col1  Col2  Col3  Col4
  1    16    17    32     <- Row 1
  2    15    18    31
  3    14    19    30
  4    13    20    29
  5    12    21    28
  6    11    22    27
  7    10    23    26
  8     9    24    25     <- Row 8
```

**Layout B** (8 col x 4 row -- used in `meacsSignalsViewer_33ch.m`):

```
Col1  Col2  Col3  Col4  Col5  Col6  Col7  Col8
  1     2     3     4     5     6     7     8     <- Row 1
 16    15    14    13    12    11    10     9     <- Row 2 (reversed)
 17    18    19    20    21    22    23    24     <- Row 3
 32    31    30    29    28    27    26    25     <- Row 4 (reversed)
```

**Channel 33 = AUX / trigger.** From bp v0.2.6d onward, the 33rd channel was added as a trigger signal. Starting with bp v0.3.6a (April 2022), EMG signals and the AUX signal are treated as **two separate probes** and saved to split files (`*_EMG.sig` with 32 channels, `*_AUX1.sig` with 1 channel).

## Recorded `.sig` file format

The `.sig` file is the raw binary format used by bp for recorded MEACS signals.

**Encoding:** Raw **uint16 little-endian** values, interleaved sample-by-sample across channels.

**Interleaving order** (for N channels, S samples total):

```
[ch1_s0, ch2_s0, ..., chN_s0, ch1_s1, ch2_s1, ..., chN_s1, ...]
```

**File variants:**

| Variant | Channels per file | Notes |
|---------|-------------------|-------|
| 32-channel (legacy) | 32 EMG only | `numChannels = 32` |
| 33-channel (v0.2.6d+) | 32 EMG + 1 AUX trigger | `numChannels = 33`; ch33 is AUX |
| Split files (v0.3.6a+) | EMG: 32, AUX: 1 | Filenames use `*_EMG.sig` and `*_AUX1.sig`; the code derives one from the other via `strrep('AUX1', 'EMG')` |

**Reading in MATLAB:**

```matlab
fh = fopen('recording.sig', 'r');
val = fread(fh, 'uint16', 0, 'l');
fclose(fh);
signal(ch, :) = val(ch:numChannels:numChannels*fix(length(val)/numChannels));
```

**Reading in TypeScript** (already implemented in `app-ts/src/live-demo-sig.ts`):

```typescript
const v = buf.readUInt16LE(i * 2);
let x = (v / MAX_LEV) * (DIN / GAIN);  // Volts RTI
```

**Abstract file:** bp also writes an `abstract.sqlite` SQLite database alongside recordings, containing tables `subject`, `protocols`, and `fields` (see `docs/oldBP/examples/readAbstract.m`). This file stores session metadata, not signal data.

## Signal processing reference

The bp MATLAB viewers implement these processing steps on the decoded EMG, which serve as reference for what Axonnic should replicate in the live path.

**Single-differential (SD) signals:**
Computed as the difference between adjacent rows in the electrode map. For Layout A (4x8), row 1 is the reference -- SD channels exist for rows 2-8 only:

```
sd_signal(map[row][col]) = signal(map[row][col]) - signal(map[row-1][col])
```

**RMS color maps:**
- Epoch-based RMS with configurable epoch length (default **500 ms** = 1024 samples at 2048 Hz)
- Computed per electrode position for both monopolar and SD signals
- Displayed as a jet colormap with configurable min/max range (default **0-50 uV RMS**)
- Optional 2D interpolation via `interp2(cmap, 4)` for smooth visualization

**Data loss metric:**
Percentage of zero-valued samples per channel. All channels should show equal data loss if the issue is packet-level (not channel-specific):

```
dataloss(ch) = count(signal(ch) == 0) / length(signal(ch)) * 100
```

**Optional bandpass filter:**
Butterworth 4th order, **20-400 Hz** (commented out by default in all viewer scripts):

```matlab
[b, a] = butter(4, [20 400] / 1024);
signal = (filtfilt(b, a, signal'))';
```

## USB serial identity

The MEACS hardware uses an **STMicroelectronics** microcontroller with a **CDC (Communications Device Class)** USB interface. The Windows drivers shipped in `docs/oldBP/Drivers/` identify the device as:

| Field | Value |
|-------|-------|
| USB VID | `0483` (STMicroelectronics) |
| USB PID | `5740` |
| Description | STMicroelectronics Virtual COM Port |
| Windows driver | `usbser.sys` (kernel) |
| Driver versions | Win7: v1.3.1 (2010), Win8: v1.4.0 (2013) |

This USB identity is relevant for **wired serial** connections (when the MEACS is connected via USB cable rather than Wi-Fi). The Axonnic TCP/Wi-Fi path does not use this USB interface -- it communicates over the MEACS Wi-Fi radio to the TCP listener on port 45453.

## bp software family and firmware context

MEACS is part of the **bp** acquisition software ecosystem (v0.3.7e, August 2022), developed by **LISiN** (Laboratorio di Ingegneria del Sistema Neuromuscolare e della Riabilitazione Motoria) at Politecnico di Torino. Author: Giacinto Luigi Cerone.

**Supported device family:**

| Device | Type | Added in bp version |
|--------|------|---------------------|
| Due / DueBio | sEMG acquisition | v0.2.3 (2018) |
| MEACS | HD-sEMG, 32ch + AUX | Early versions; settings HW interface from FW > 0.5.5a |
| Sessantaquattro | 64-channel HD-sEMG | v0.2.8 (June 2020) |
| Muovi | sEMG | v0.2.9 (July 2020) |
| RoMot | sEMG + 9-axis IMU | v0.2.9 (July 2020); modular from v0.3.2c |
| uStim | Microstimulation | v0.2.5 (May 2019) |
| Myo-ARt | AR-based sEMG feedback | v0.3.0a (Feb 2021) |

**Key MEACS changelog entries:**

- **v0.2.6d** (Aug 2019): 33rd channel added as trigger
- **v0.3.5a** (Nov 2021): Sensor Unit specific settings for MEACS; MEACS settings Hardware interface (requires **MEACS FW > 0.5.5a**)
- **v0.3.6a** (Apr 2022): EMG and AUX split into separate probes (two `.sig` files per recording)
- **v0.3.7e** (Aug 2022): Linux porting for MEACS supported

**RoMot IMU format** (for reference, in case RoMot probes are connected alongside MEACS):
- 13 IMU channels: Euler angles (3), Quaternions (4), Linear acceleration (3), Gravity vector (3)
- uint16 with 32768 offset added by firmware (subtract to recover signed values)
- Quaternion divisor: 16384
- EMG: 16-bit ADC, 2500 mV range, gain 120 V/V, 1000 Hz
- IMU: 100 Hz, stored in `*_IMU.sig`

## MATLAB / bp parity: TCP decode vs offline `.sig`

Live TCP uses the same ADC scaling and channel count as the bp MATLAB viewers for EMG (see **Reading in MATLAB** above). The TypeScript path is implemented in `app-ts/src/meacs-decode.ts` (2048 Hz, 32 EMG channels, uint16 LE interleaved after frame metadata, volts RTI = `(raw/65535)*2.4/192`, then per-frame DC removal on the decoded frame).
The Live Monitor displays amplitude in volts and shows summary stats (`mean`, `RMS`, `peak |V|`) in the same units; convert to microvolts with `µV = V × 10^6` when comparing against lab notes.
The monitor now defaults to a **120 s target window** with a clean startup phase: the x-axis stays fixed and fills from left to right until the window is full, then automatically rolls forward.
Display aggregation modes are: `raw` (signed mean per display bin), `rms`, `mav`, and `peak`; with adjustable bin width (`binMs`), extra moving-average smoothing (in bins), and display point budget (`maxPoints`).

**Terminal verification (no hardware):** extract the device→host TCP payload from a Wireshark capture and run the same `parseFrames` + `decodeFrame` code the server uses:

```bash
cd app-ts && npx tsx ../scripts/verify_meacs_stream.ts "../docs/wireshark capture.pcapng"
```

Optional: plot channel 1 in MATLAB after the script writes `scripts/_scratch/meacs_verify_ch1.csv`:

```text
run scripts/matlab/plot_meacs_verify.m
```

**Remaining optional gaps (not required for basic live EMG):**
- AUX as a 33rd channel in the TCP frame (if present in your firmware) is not yet split out separately from EMG in `decodeFrame`.
- Optional bp-style **20–400 Hz** bandpass (off by default in vendor viewers) is not applied on the live TCP path.
