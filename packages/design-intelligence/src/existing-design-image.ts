import { inflateSync } from 'node:zlib';
import { type DesignObservations, emptyObservations, observe } from './existing-design.js';
import { calculateRawContrastRatio } from './types.js';

interface Png {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  palette: Buffer;
  transparency: Buffer;
  pixels: Buffer;
  interlaced: boolean;
}

interface ColorArea {
  rgb: [number, number, number];
  hex: string;
  count: number;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const BIT_DEPTHS: Record<number, number[]> = {
  0: [1, 2, 4, 8, 16],
  2: [8, 16],
  3: [1, 2, 4, 8],
  4: [8, 16],
  6: [8, 16],
};
// x start, y start, x step, y step of the seven Adam7 passes.
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;
// Decoding needs the whole inflated image in memory, and a cropped or scaled copy shows the same colors.
const MAX_INFLATED_BYTES = 128 * 1024 * 1024;
const TARGET_SAMPLES = 250_000;
// Euclidean RGB distance under which two shades count as one color, such as anti-aliased edges.
const MERGE_DISTANCE = 12;
const MAX_CLUSTERS = 64;
const MIN_PERMILLE = 5;
const COLORS_KEPT = 16;
const PIXELS_ONLY =
  'Fonts, radii, spacing and shadows cannot be read reliably from pixels, so none were recorded.';

/** Records the dominant colors of a PNG screenshot. Other formats return a note and no values. */
export function observeImage(buffer: Buffer, origin: string): DesignObservations {
  const observations = emptyObservations();
  let note: string;
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    note = `${formatName(buffer)} is not decoded. Convert it to PNG, or pass the colors, fonts and sizes you can see as observed values.`;
  } else {
    try {
      note = observePng(decodePng(buffer), origin, observations);
    } catch (error) {
      note = `The PNG could not be decoded: ${error instanceof Error ? error.message : String(error)}`;
    }
  }
  observations.sources.push({ kind: 'image', origin, note });
  return observations;
}

function formatName(buffer: Buffer): string {
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'A JPEG image';
  if (buffer.subarray(0, 4).toString('latin1') === 'GIF8') return 'A GIF image';
  if (buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'A WebP image';
  return 'This file';
}

function decodePng(buffer: Buffer): Png {
  let header: Buffer | undefined;
  let palette: Buffer = Buffer.alloc(0);
  let transparency: Buffer = Buffer.alloc(0);
  const data: Buffer[] = [];
  for (let offset = 8; offset + 8 <= buffer.length; ) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const end = offset + 8 + length;
    if (end + 4 > buffer.length) throw new Error(`the ${type} chunk is truncated.`);
    const body = buffer.subarray(offset + 8, end);
    if (type === 'IHDR') header = body;
    else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') transparency = body;
    else if (type === 'IDAT') data.push(body);
    else if (type === 'IEND') break;
    offset = end + 4;
  }
  if (!header || header.length < 13) throw new Error('the IHDR chunk is missing.');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const bitDepth = header.readUInt8(8);
  const colorType = header.readUInt8(9);
  const interlaced = header.readUInt8(12) === 1;
  if (!BIT_DEPTHS[colorType]?.includes(bitDepth)) {
    throw new Error(`color type ${colorType} at bit depth ${bitDepth} is not valid PNG.`);
  }
  if (colorType === 3 && palette.length === 0) throw new Error('the PLTE chunk is missing.');
  const png = { width, height, bitDepth, colorType, palette, transparency, interlaced };
  const expected = passes(png).reduce((sum, pass) => sum + pass.height * (1 + pass.rowBytes), 0);
  if (expected === 0) throw new Error('the image has no pixels.');
  if (expected > MAX_INFLATED_BYTES) {
    throw new Error(`${width}x${height} is too large. Crop or scale it down and try again.`);
  }
  const pixels = inflateSync(Buffer.concat(data), { maxOutputLength: expected });
  if (pixels.length < expected) throw new Error('the image data is truncated.');
  return { ...png, pixels };
}

function passes(png: Omit<Png, 'pixels'>): Array<{
  width: number;
  height: number;
  rowBytes: number;
}> {
  const grid = png.interlaced ? ADAM7 : ([[0, 0, 1, 1]] as const);
  const bitsPerPixel = CHANNELS[png.colorType]! * png.bitDepth;
  return grid.flatMap(([x0, y0, dx, dy]) => {
    const width = Math.ceil(Math.max(0, png.width - x0) / dx);
    const height = Math.ceil(Math.max(0, png.height - y0) / dy);
    return width && height
      ? [{ width, height, rowBytes: Math.ceil((width * bitsPerPixel) / 8) }]
      : [];
  });
}

function observePng(png: Png, origin: string, obs: DesignObservations): string {
  const stride = Math.max(1, Math.floor(Math.sqrt((png.width * png.height) / TARGET_SAMPLES)));
  const exact = new Map<number, number>();
  let sampled = 0;
  forEachSampledPixel(png, stride, (r, g, b) => {
    const key = (r << 16) | (g << 8) | b;
    exact.set(key, (exact.get(key) ?? 0) + 1);
    sampled++;
  });
  const size = `PNG ${png.width}x${png.height}${png.interlaced ? ' (interlaced)' : ''}`;
  if (sampled === 0) return `${size} has no opaque pixels. ${PIXELS_ONLY}`;

  const colors = dominantColors(exact, sampled);
  const [background] = colors;
  for (const color of colors) {
    observe(obs, 'colors', color.hex, origin, {
      role: color === background ? 'background' : roleAgainst(color, background!),
      count: color.count,
    });
  }
  return `${size}: sampled ${sampled} opaque pixels (every ${stride} rows and columns) and kept ${colors.length} colors that cover at least 0.5% of the area. Counts are per mille of that area. ${PIXELS_ONLY}`;
}

function dominantColors(exact: Map<number, number>, total: number): ColorArea[] {
  const byCount = [...exact].sort((a, b) => b[1] - a[1]);
  const clusters: Array<{ rgb: [number, number, number]; pixels: number }> = [];
  for (const [key, pixels] of byCount) {
    const rgb: [number, number, number] = [(key >> 16) & 255, (key >> 8) & 255, key & 255];
    const near = clusters.find(
      (cluster) =>
        Math.hypot(...cluster.rgb.map((channel, i) => channel - rgb[i]!)) <= MERGE_DISTANCE,
    );
    if (near) near.pixels += pixels;
    else if (clusters.length < MAX_CLUSTERS) clusters.push({ rgb, pixels });
  }
  return clusters
    .map(({ rgb, pixels }) => ({
      rgb,
      hex: `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase(),
      count: Math.round((pixels / total) * 1000),
    }))
    .filter((color) => color.count >= MIN_PERMILLE)
    .sort((a, b) => b.count - a.count)
    .slice(0, COLORS_KEPT);
}

function roleAgainst(
  color: ColorArea,
  background: ColorArea,
): 'fill' | 'text' | 'background' | undefined {
  const chroma = (Math.max(...color.rgb) - Math.min(...color.rgb)) / 255;
  if (chroma >= 0.25) return 'fill';
  const contrast = calculateRawContrastRatio(color.hex, background.hex) ?? 1;
  if (contrast >= 4.5 && color.count < 150) return 'text';
  if (color.count >= 100) return 'background';
  return undefined;
}

function forEachSampledPixel(
  png: Png,
  stride: number,
  visit: (r: number, g: number, b: number) => void,
): void {
  const { pixels, bitDepth, colorType, palette, transparency } = png;
  const channels = CHANNELS[colorType]!;
  const filterDistance = Math.max(1, (channels * bitDepth) / 8);
  const maxSample = (1 << Math.min(bitDepth, 8)) - 1;
  // shortcut: the tRNS color key is compared only below 16 bits; 16-bit keyed images are rare.
  const key =
    bitDepth < 16 && (colorType === 0 || colorType === 2) && transparency.length >= channels * 2
      ? Array.from({ length: channels }, (_, i) => transparency.readUInt16BE(i * 2))
      : undefined;
  const sampleAt = (row: number, index: number): number => {
    if (bitDepth >= 8) return pixels[row + index * (bitDepth / 8)]!;
    const bit = index * bitDepth;
    return (pixels[row + (bit >> 3)]! >> (8 - bitDepth - (bit & 7))) & maxSample;
  };
  const scale = (value: number): number =>
    bitDepth < 8 ? Math.round((value * 255) / maxSample) : value;

  let offset = 0;
  for (const pass of passes(png)) {
    for (let y = 0; y < pass.height; y++) {
      const row = offset + y * (pass.rowBytes + 1) + 1;
      unfilterRow(
        pixels,
        row,
        y === 0 ? -1 : row - pass.rowBytes - 1,
        pass.rowBytes,
        filterDistance,
      );
      if (y % stride !== 0) continue;
      for (let x = 0; x < pass.width; x += stride) {
        const samples = Array.from({ length: channels }, (_, i) => sampleAt(row, x * channels + i));
        if (key?.every((value, i) => value === samples[i])) continue;
        if (colorType === 3) {
          const index = samples[0]!;
          if (index * 3 + 2 >= palette.length || (transparency[index] ?? 255) < 128) continue;
          visit(palette[index * 3]!, palette[index * 3 + 1]!, palette[index * 3 + 2]!);
        } else if (colorType === 0 || colorType === 4) {
          if (colorType === 4 && samples[1]! < 128) continue;
          const gray = scale(samples[0]!);
          visit(gray, gray, gray);
        } else if (colorType === 2 || samples[3]! >= 128) {
          visit(samples[0]!, samples[1]!, samples[2]!);
        }
      }
    }
    offset += pass.height * (pass.rowBytes + 1);
  }
}

function unfilterRow(
  pixels: Buffer,
  row: number,
  previous: number,
  rowBytes: number,
  distance: number,
): void {
  const filter = pixels[row - 1];
  if (filter === 0) return;
  for (let i = 0; i < rowBytes; i++) {
    const left = i >= distance ? pixels[row + i - distance]! : 0;
    const up = previous >= 0 ? pixels[previous + i]! : 0;
    const upLeft = previous >= 0 && i >= distance ? pixels[previous + i - distance]! : 0;
    let predictor: number;
    if (filter === 1) predictor = left;
    else if (filter === 2) predictor = up;
    else if (filter === 3) predictor = (left + up) >> 1;
    else if (filter === 4) predictor = paeth(left, up, upLeft);
    else throw new Error(`filter type ${filter} is not valid PNG.`);
    pixels[row + i] = (pixels[row + i]! + predictor) & 255;
  }
}

function paeth(left: number, up: number, upLeft: number): number {
  const estimate = left + up - upLeft;
  const toLeft = Math.abs(estimate - left);
  const toUp = Math.abs(estimate - up);
  const toUpLeft = Math.abs(estimate - upLeft);
  if (toLeft <= toUp && toLeft <= toUpLeft) return left;
  return toUp <= toUpLeft ? up : upLeft;
}
