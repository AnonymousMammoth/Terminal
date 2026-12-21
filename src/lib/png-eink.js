/**
 * Pure-Node PNG decoder + top-left crop + e-ink grayscale quantizer + rotation + PNG Color-Type-0 encoder.
 *
 * Why pure Node (zero native deps)?
 *   1. Works identically on macOS, x86_64 Synology/QNAP/Unraid, and ARM64 Raspberry Pi.
 *   2. Guarantees strictly spec-compliant 8-bit Grayscale (color type 0), non-interlaced PNGs
 *      required by Kindle 3's built-in `/usr/sbin/eips -g` framebuffer tool.
 */
import zlib from 'node:zlib';

const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Precompute CRC-32 table (IEEE 802.3 polynomial)
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decode a non-interlaced 8-bit PNG (Gray, RGB, GrayA, RGBA) into a flat 8-bit luminance buffer.
 */
export function decodePngToGrayscale(pngBuffer) {
  if (pngBuffer.length < 8 || !pngBuffer.subarray(0, 8).equals(PNG_SIG)) {
    throw new Error('Invalid PNG signature');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idatChunks = [];

  while (offset + 8 <= pngBuffer.length) {
    const length = pngBuffer.readUInt32BE(offset);
    const type = pngBuffer.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBuffer.length) break;

    if (type === 'IHDR') {
      width = pngBuffer.readUInt32BE(dataStart);
      height = pngBuffer.readUInt32BE(dataStart + 4);
      bitDepth = pngBuffer[dataStart + 8];
      colorType = pngBuffer[dataStart + 9];
      interlace = pngBuffer[dataStart + 12];
    } else if (type === 'IDAT') {
      idatChunks.push(pngBuffer.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }

    offset = dataEnd + 4;
  }

  if (bitDepth !== 8) {
    throw new Error(`Unsupported PNG bit depth: ${bitDepth} (expected 8)`);
  }
  if (interlace !== 0) {
    throw new Error('Interlaced PNGs are not supported');
  }

  const channelsByType = { 0: 1, 2: 3, 4: 2, 6: 4 };
  const bpp = channelsByType[colorType];
  if (!bpp) {
    throw new Error(`Unsupported PNG color type: ${colorType}`);
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const expected = height * (stride + 1);
  if (raw.length < expected) {
    throw new Error(`Truncated PNG IDAT stream: got ${raw.length}, expected ${expected}`);
  }

  const recon = Buffer.alloc(height * stride);
  const gray = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcRow = y * (stride + 1) + 1;
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;

    for (let x = 0; x < stride; x++) {
      const rawByte = raw[srcRow + x];
      const a = x >= bpp ? recon[dstRow + x - bpp] : 0;
      const b = y > 0 ? recon[prevRow + x] : 0;
      const c = (x >= bpp && y > 0) ? recon[prevRow + x - bpp] : 0;

      let val;
      switch (filter) {
        case 0: val = rawByte; break;
        case 1: val = (rawByte + a) & 0xff; break;
        case 2: val = (rawByte + b) & 0xff; break;
        case 3: val = (rawByte + ((a + b) >> 1)) & 0xff; break;
        case 4: val = (rawByte + paethPredictor(a, b, c)) & 0xff; break;
        default: throw new Error(`Unknown PNG filter type: ${filter}`);
      }
      recon[dstRow + x] = val;
    }

    // Convert row to 8-bit grayscale luminance (compositing alpha over pure white)
    for (let px = 0; px < width; px++) {
      const i = dstRow + px * bpp;
      let lum;
      if (colorType === 0) {
        lum = recon[i];
      } else if (colorType === 4) {
        const a = recon[i + 1] / 255;
        lum = Math.round(recon[i] * a + 255 * (1 - a));
      } else if (colorType === 2) {
        lum = Math.round(0.299 * recon[i] + 0.587 * recon[i + 1] + 0.114 * recon[i + 2]);
      } else {
        const a = recon[i + 3] / 255;
        const r = recon[i] * a + 255 * (1 - a);
        const g = recon[i + 1] * a + 255 * (1 - a);
        const b = recon[i + 2] * a + 255 * (1 - a);
        lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      }
      gray[y * width + px] = lum;
    }
  }

  return { width, height, gray };
}

/**
 * Crop a grayscale buffer to exact top-left (targetWidth x targetHeight).
 */
export function cropGrayscale(gray, srcW, srcH, targetW, targetH) {
  if (srcW === targetW && srcH === targetH) {
    return { width: srcW, height: srcH, gray };
  }
  if (srcW < targetW || srcH < targetH) {
    throw new Error(`Captured PNG (${srcW}x${srcH}) is smaller than target (${targetW}x${targetH})`);
  }
  const out = new Uint8Array(targetW * targetH);
  for (let y = 0; y < targetH; y++) {
    const srcStart = y * srcW;
    out.set(gray.subarray(srcStart, srcStart + targetW), y * targetW);
  }
  return { width: targetW, height: targetH, gray: out };
}

/**
 * Quantize luminance buffer to N levels (Kindle 3 Pearl e-ink supports 16 gray levels).
 * Keeps pure white and crisp pure black intact for maximum text clarity.
 */
export function quantizeEink(gray, levels = 16) {
  if (!levels || levels < 2 || levels >= 256) return gray;
  const out = new Uint8Array(gray.length);
  const step = 255 / (levels - 1);
  for (let i = 0; i < gray.length; i++) {
    const v = gray[i];
    if (v <= 10) {
      out[i] = 0;
    } else if (v >= 246) {
      out[i] = 255;
    } else {
      out[i] = Math.round(Math.round(v / step) * step);
    }
  }
  return out;
}

/**
 * Rotate a 1-channel grayscale buffer by 0, 90, 180, or 270 degrees clockwise.
 *   - 90° CW:  800x600 landscape -> 600x800 Kindle portrait (keyboard on the RIGHT)
 *   - 270° CW: 800x600 landscape -> 600x800 Kindle portrait (keyboard on the LEFT)
 */
export function rotateGrayscale(gray, width, height, degrees = 0) {
  const deg = ((degrees % 360) + 360) % 360;
  if (deg === 0) {
    return { width, height, gray };
  }
  if (deg === 180) {
    const out = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        out[(height - 1 - y) * width + (width - 1 - x)] = gray[y * width + x];
      }
    }
    return { width, height, gray: out };
  }
  if (deg === 90) {
    const outW = height;
    const outH = width;
    const out = new Uint8Array(outW * outH);
    for (let y = 0; y < height; y++) {
      const dstX = height - 1 - y;
      for (let x = 0; x < width; x++) {
        out[x * outW + dstX] = gray[y * width + x];
      }
    }
    return { width: outW, height: outH, gray: out };
  }
  if (deg === 270) {
    const outW = height;
    const outH = width;
    const out = new Uint8Array(outW * outH);
    for (let y = 0; y < height; y++) {
      const dstX = y;
      for (let x = 0; x < width; x++) {
        out[(width - 1 - x) * outW + dstX] = gray[y * width + x];
      }
    }
    return { width: outW, height: outH, gray: out };
  }
  throw new Error(`Rotation must be 0, 90, 180, or 270 (got ${degrees})`);
}

/**
 * Encode a 1-channel 8-bit grayscale buffer into a strict PNG Color-Type-0 non-interlaced image.
 */
export function encodeGrayscalePng(gray, width, height) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth: 8-bit
  ihdr[9] = 0; // color type: 0 (grayscale, NO alpha)
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: standard
  ihdr[12] = 0; // interlace: none

  // Use Sub filter (type 1) per scanline for compact e-ink PNGs (~15–35 KB)
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y++) {
    const rowOff = y * (width + 1);
    const srcOff = y * width;
    raw[rowOff] = 1; // Filter type 1: Sub
    raw[rowOff + 1] = gray[srcOff];
    for (let x = 1; x < width; x++) {
      raw[rowOff + 1 + x] = (gray[srcOff + x] - gray[srcOff + x - 1]) & 0xff;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    PNG_SIG,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

/**
 * Full pipeline: take a Chrome RGBA/RGB PNG buffer, crop strictly to target (width x height),
 * quantize to 16-level e-ink grayscale, and produce both upright preview and rotated Kindle PNGs.
 */
export function convertForKindle(
  rgbPngBuffer,
  { rotation = 90, quantizeLevels = 16, cropWidth = null, cropHeight = null } = {}
) {
  const decoded = decodePngToGrayscale(rgbPngBuffer);
  const targetW = cropWidth || decoded.width;
  const targetH = cropHeight || decoded.height;
  const cropped = cropGrayscale(decoded.gray, decoded.width, decoded.height, targetW, targetH);
  const quantized = quantizeEink(cropped.gray, quantizeLevels);
  const previewPng = encodeGrayscalePng(quantized, cropped.width, cropped.height);

  if (rotation === 0) {
    return {
      previewPng,
      kindlePng: previewPng,
      width: cropped.width,
      height: cropped.height,
      kindleWidth: cropped.width,
      kindleHeight: cropped.height,
    };
  }

  const rotated = rotateGrayscale(quantized, cropped.width, cropped.height, rotation);
  const kindlePng = encodeGrayscalePng(rotated.gray, rotated.width, rotated.height);
  return {
    previewPng,
    kindlePng,
    width: cropped.width,
    height: cropped.height,
    kindleWidth: rotated.width,
    kindleHeight: rotated.height,
  };
}
