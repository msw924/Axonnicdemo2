/**
 * Minimal NPY parser for 2D float32/float64 arrays (C order).
 * Used by the label API to load .npy files from data/raw/ for visualisation and segment save.
 * See NEP 1 (numpy.org/neps/nep-0001-npy-format.html).
 */

const NPY_MAGIC = Buffer.from([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59]); // \x93NUMPY

export function parseNpyBuffer(buffer: Buffer): number[][] {
  if (buffer.length < 10 || !buffer.subarray(0, 6).equals(NPY_MAGIC)) {
    throw new Error("Invalid NPY: bad magic");
  }
  const major = buffer[6];
  const minor = buffer[7];
  let headerLen: number;
  let headerStart = 8;
  if (major === 1) {
    headerLen = buffer.readUInt16LE(8);
    headerStart = 10;
  } else if (major === 2) {
    headerLen = buffer.readUInt32LE(8);
    headerStart = 12;
  } else {
    throw new Error("Unsupported NPY version");
  }
  const headerEnd = headerStart + headerLen;
  if (buffer.length < headerEnd) {
    throw new Error("Invalid NPY: truncated header");
  }
  const headerStr = buffer.toString("ascii", headerStart, headerEnd);

  const descrMatch = headerStr.match(/'(descr)'\s*:\s*'([^']+)'/);
  const fortranMatch = headerStr.match(/'(fortran_order)'\s*:\s*(False|True)/);
  const shapeMatch = headerStr.match(/'(shape)'\s*:\s*\(\s*(\d+)\s*,\s*(\d+)\s*,?\s*\)/);
  if (!descrMatch || !fortranMatch || !shapeMatch) {
    throw new Error("NPY header missing descr, fortran_order, or shape");
  }
  const descr = descrMatch[2];
  const fortranOrder = fortranMatch[2] === "True";
  if (fortranOrder) {
    throw new Error("NPY fortran_order True not supported");
  }
  const dim0 = parseInt(shapeMatch[2], 10);
  const dim1 = parseInt(shapeMatch[3], 10);
  if (!Number.isFinite(dim0) || !Number.isFinite(dim1) || dim0 < 0 || dim1 < 0) {
    throw new Error("Invalid NPY shape");
  }

  let elementSize: number;
  let littleEndian: boolean;
  if (descr === "<f4" || descr === "|f4") {
    elementSize = 4;
    littleEndian = true;
  } else if (descr === ">f4") {
    elementSize = 4;
    littleEndian = false;
  } else if (descr === "<f8" || descr === "|f8") {
    elementSize = 8;
    littleEndian = true;
  } else if (descr === ">f8") {
    elementSize = 8;
    littleEndian = false;
  } else {
    throw new Error("NPY dtype not supported (need float32/float64): " + descr);
  }

  const dataStart = headerEnd;
  const totalElements = dim0 * dim1;
  const dataLen = totalElements * elementSize;
  if (buffer.length < dataStart + dataLen) {
    throw new Error("Invalid NPY: truncated data");
  }

  const channels: number[][] = [];
  const isRowMajorSamplesFirst = dim0 > dim1;
  const nSamples = isRowMajorSamplesFirst ? dim0 : dim1;
  const nChannels = isRowMajorSamplesFirst ? dim1 : dim0;

  for (let c = 0; c < nChannels; c++) {
    const col: number[] = [];
    for (let s = 0; s < nSamples; s++) {
      let offset: number;
      if (isRowMajorSamplesFirst) {
        offset = dataStart + (s * nChannels + c) * elementSize;
      } else {
        offset = dataStart + (c * nSamples + s) * elementSize;
      }
      let val: number;
      if (elementSize === 4) {
        val = littleEndian ? buffer.readFloatLE(offset) : buffer.readFloatBE(offset);
      } else {
        val = littleEndian ? buffer.readDoubleLE(offset) : buffer.readDoubleBE(offset);
      }
      col.push(val);
    }
    channels.push(col);
  }
  return channels;
}
