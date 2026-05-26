/**
 * MEACS frame → sample decoder.
 * Extracts 32-channel uint16 LE samples from framed TCP payloads.
 */

export const SAMPLE_RATE_HZ = 2048;
export const CHANNEL_COUNT = 32;

const ADC_MAX = 65535;
const ADC_DIN = 2.4;
const ADC_GAIN = 192;
const FRAME_HEADER_PREFIX = Buffer.from([0x00, 0xfe, 0xfe, 0x00, 0x00]);
const BLOCK_SEPARATOR = Buffer.from([0x00, 0xda, 0x00, 0x00]);
// Each timeslice is 66 bytes: 32 EMG channels (64 bytes) + 1 AUX channel (2 bytes).
// Sample data begins immediately after the 5-byte frame header — no metadata prefix.
const PAYLOAD_METADATA_BYTES = 0;
const BYTES_PER_TIMESLICE = (CHANNEL_COUNT + 1) * 2; // 66

export interface DecodedFrame {
  channels: number[][];
  /** AUX channel samples, normalised 0–1 (uint16 LE bytes 64-65 of each 66-byte timeslice). */
  aux: number[];
  timestampMs: number | null;
}

export function decodeFrame(frameBytes: Buffer): DecodedFrame {
  const channels = Array.from({ length: CHANNEL_COUNT }, (): number[] => []);
  const aux: number[] = [];
  if (frameBytes.length === 0) return { channels, aux, timestampMs: null };

  let payload = frameBytes;
  if (payload.subarray(0, FRAME_HEADER_PREFIX.length).equals(FRAME_HEADER_PREFIX)) {
    payload = payload.subarray(FRAME_HEADER_PREFIX.length);
  }

  const sepIdx = payload.indexOf(BLOCK_SEPARATOR);
  if (sepIdx >= 0) {
    payload = payload.subarray(0, sepIdx);
  }

  if (payload.length <= PAYLOAD_METADATA_BYTES) {
    return { channels, aux, timestampMs: null };
  }
  payload = payload.subarray(PAYLOAD_METADATA_BYTES);

  const samplesPerChannel = Math.floor(payload.length / BYTES_PER_TIMESLICE);
  if (samplesPerChannel <= 0) return { channels, aux, timestampMs: null };

  for (let sampleIndex = 0; sampleIndex < samplesPerChannel; sampleIndex++) {
    const base = sampleIndex * BYTES_PER_TIMESLICE;
    for (let channelIndex = 0; channelIndex < CHANNEL_COUNT; channelIndex++) {
      const raw = payload.readUInt16LE(base + channelIndex * 2);
      const volts = (raw / ADC_MAX) * (ADC_DIN / ADC_GAIN);
      channels[channelIndex]!.push(volts);
    }
    // Bytes 64-65: AUX channel, normalised 0–1.
    aux.push(payload.readUInt16LE(base + CHANNEL_COUNT * 2) / ADC_MAX);
  }

  // Match .sig decode preprocessing: remove DC offset per channel.
  for (const channel of channels) {
    if (channel.length === 0) continue;
    let sum = 0;
    for (const value of channel) sum += value;
    const mean = sum / channel.length;
    for (let i = 0; i < channel.length; i++) channel[i] = channel[i]! - mean;
  }

  return { channels, aux, timestampMs: null };
}
