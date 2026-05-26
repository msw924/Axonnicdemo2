/**
 * MEACS frame parser: locate frame boundaries in binary stream.
 * Header sentinel: 00 fe fe 00 00; block separator: 00 da 00 00.
 * Same algorithm as meacs_frames.py.
 */

export const FRAME_HEADER_PREFIX = Buffer.from([0x00, 0xfe, 0xfe, 0x00, 0x00]);
export const BLOCK_SEPARATOR = Buffer.from([0x00, 0xda, 0x00, 0x00]);

export interface Frame {
  offset: number;
  length: number;
  payload: Buffer;
}

export function* parseFrames(buffer: Buffer): Generator<Frame> {
  let offset = 0;
  const prefixLen = FRAME_HEADER_PREFIX.length;
  while (offset <= buffer.length - prefixLen) {
    const idx = buffer.indexOf(FRAME_HEADER_PREFIX, offset);
    if (idx === -1) break;
    const searchStart = idx + prefixLen;
    let endIdx = buffer.length;
    const nextHeader = buffer.indexOf(FRAME_HEADER_PREFIX, searchStart);
    const sepIdx = buffer.indexOf(BLOCK_SEPARATOR, idx);
    if (nextHeader !== -1) endIdx = Math.min(endIdx, nextHeader);
    if (sepIdx !== -1 && sepIdx > idx && sepIdx < endIdx) {
      endIdx = sepIdx + BLOCK_SEPARATOR.length;
    }
    const length = endIdx - idx;
    yield { offset: idx, length, payload: buffer.subarray(idx, endIdx) };
    offset = endIdx;
  }
}
