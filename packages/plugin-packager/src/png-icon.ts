import { deflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    const byte = buf[i] ?? 0;
    c = (CRC32_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function clampByte(v: number): number {
  if (v <= 0) return 0;
  if (v >= 255) return 255;
  return Math.round(v);
}

function blendPixel(
  dst: [number, number, number, number],
  src: [number, number, number, number],
): [number, number, number, number] {
  const sa = src[3] / 255;
  const da = dst[3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    clampByte((src[0] * sa + dst[0] * da * (1 - sa)) / outA),
    clampByte((src[1] * sa + dst[1] * da * (1 - sa)) / outA),
    clampByte((src[2] * sa + dst[2] * da * (1 - sa)) / outA),
    clampByte(outA * 255),
  ];
}

function roundedRectSignedDistance(
  px: number,
  py: number,
  cx: number,
  cy: number,
  halfW: number,
  halfH: number,
  radius: number,
): number {
  const qx = Math.abs(px - cx) - halfW + radius;
  const qy = Math.abs(py - cy) - halfH + radius;
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

function segmentDistance(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export interface DeterministicIconOptions {
  size?: number;
  accent?: 'claude' | 'codex';
}

/**
 * Generates a deterministic 512x512 RGBA PNG geometric icon for Design System Studio
 * using only Node built-in `node:zlib` (zero external image dependencies).
 */
export function generateDeterministicPluginIconPng(options: DeterministicIconOptions = {}): Buffer {
  const size = options.size ?? 512;
  const accent = options.accent ?? 'claude';
  const rowStride = 1 + size * 4;
  const raw = Buffer.alloc(rowStride * size);

  const bgTop: [number, number, number] = accent === 'codex' ? [15, 23, 42] : [13, 22, 43];
  const bgBot: [number, number, number] = accent === 'codex' ? [30, 64, 175] : [14, 116, 144];
  const glowColor: [number, number, number] = accent === 'codex' ? [56, 189, 248] : [45, 212, 191];

  const center = size / 2;
  const outerHalf = size * 0.44;
  const outerRadius = size * 0.19;

  // Triple-Graph SSOT geometric nodes
  const nodes: Array<{ x: number; y: number; r: number; fill: [number, number, number] }> = [
    { x: size * 0.34, y: size * 0.35, r: size * 0.085, fill: [248, 250, 252] },
    { x: size * 0.67, y: size * 0.35, r: size * 0.072, fill: [56, 189, 248] },
    { x: size * 0.505, y: size * 0.65, r: size * 0.095, fill: [52, 211, 153] },
  ];

  const edges: Array<[number, number]> = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];

  for (let y = 0; y < size; y += 1) {
    const rowOffset = y * rowStride;
    raw[rowOffset] = 0; // PNG filter type 0 (None)

    for (let x = 0; x < size; x += 1) {
      const distOuter = roundedRectSignedDistance(
        x + 0.5,
        y + 0.5,
        center,
        center,
        outerHalf,
        outerHalf,
        outerRadius,
      );

      let pixel: [number, number, number, number] = [0, 0, 0, 0];

      if (distOuter < 1.2) {
        const edgeAlpha = distOuter <= -0.8 ? 1 : Math.max(0, Math.min(1, (1.2 - distOuter) / 2));
        const t = (x * 0.35 + y * 0.65) / size;
        const r = bgTop[0] + (bgBot[0] - bgTop[0]) * t;
        const g = bgTop[1] + (bgBot[1] - bgTop[1]) * t;
        const b = bgTop[2] + (bgBot[2] - bgTop[2]) * t;

        // Soft radial highlight in upper-left
        const distGlow = Math.hypot(x - size * 0.28, y - size * 0.24) / (size * 0.62);
        const glow = Math.max(0, 1 - distGlow) * 0.34;
        pixel = [
          clampByte(r + (glowColor[0] - r) * glow),
          clampByte(g + (glowColor[1] - g) * glow),
          clampByte(b + (glowColor[2] - b) * glow),
          clampByte(edgeAlpha * 255),
        ];

        // Subtle inner geometric frame border
        const distInnerFrame = roundedRectSignedDistance(
          x + 0.5,
          y + 0.5,
          center,
          center,
          size * 0.36,
          size * 0.36,
          size * 0.12,
        );
        if (Math.abs(distInnerFrame) < size * 0.008) {
          const lineCov = 1 - Math.abs(distInnerFrame) / (size * 0.008);
          pixel = blendPixel(pixel, [226, 232, 240, clampByte(lineCov * 62)]);
        }

        // Subtle token grid lines inside inner frame
        if (distInnerFrame < 0) {
          const gridStep = size / 8;
          const gx = Math.abs(((x + 0.5) % gridStep) - gridStep / 2);
          const gy = Math.abs(((y + 0.5) % gridStep) - gridStep / 2);
          if (gx > gridStep / 2 - 1 || gy > gridStep / 2 - 1) {
            pixel = blendPixel(pixel, [148, 163, 184, 24]);
          }
        }

        // Connecting graph edges
        const strokeHalf = size * 0.017;
        for (const [aIdx, bIdx] of edges) {
          const a = nodes[aIdx]!;
          const b = nodes[bIdx]!;
          const dSeg = segmentDistance(x + 0.5, y + 0.5, a.x, a.y, b.x, b.y);
          if (dSeg < strokeHalf + 1.2) {
            const cov = Math.max(0, Math.min(1, (strokeHalf + 1.2 - dSeg) / 2.2));
            pixel = blendPixel(pixel, [224, 242, 254, clampByte(cov * 220)]);
          }
        }

        // Geometric token/graph nodes with dark ring + crisp fill
        for (const node of nodes) {
          const dNode = Math.hypot(x + 0.5 - node.x, y + 0.5 - node.y);
          const outerRing = node.r + size * 0.018;
          if (dNode < outerRing + 1.2) {
            const ringCov = Math.max(0, Math.min(1, (outerRing + 1.2 - dNode) / 2.2));
            pixel = blendPixel(pixel, [15, 23, 42, clampByte(ringCov * 215)]);
          }
          if (dNode < node.r + 1.0) {
            const fillCov = Math.max(0, Math.min(1, (node.r + 1.0 - dNode) / 2.0));
            pixel = blendPixel(pixel, [
              node.fill[0],
              node.fill[1],
              node.fill[2],
              clampByte(fillCov * 255),
            ]);
          }
          const innerDot = node.r * 0.38;
          if (dNode < innerDot + 1.0) {
            const dotCov = Math.max(0, Math.min(1, (innerDot + 1.0 - dNode) / 2.0));
            pixel = blendPixel(pixel, [15, 23, 42, clampByte(dotCov * 210)]);
          }
        }
      }

      const pxOffset = rowOffset + 1 + x * 4;
      raw[pxOffset] = pixel[0];
      raw[pxOffset + 1] = pixel[1];
      raw[pxOffset + 2] = pixel[2];
      raw[pxOffset + 3] = pixel[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression deflate
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const idatData = deflateSync(raw, { level: 9 });

  return Buffer.concat([
    PNG_SIGNATURE,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', idatData),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}
