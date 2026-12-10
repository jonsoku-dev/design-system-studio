import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { type DesignObservations, observeFigmaJson, observeImage } from '../src/index.js';

const float = (hex: string) => ({
  r: Number.parseInt(hex.slice(1, 3), 16) / 255,
  g: Number.parseInt(hex.slice(3, 5), 16) / 255,
  b: Number.parseInt(hex.slice(5, 7), 16) / 255,
  a: 1,
});
const solid = (hex: string) => [{ type: 'SOLID', color: float(hex) }];

function color(observations: DesignObservations, hex: string) {
  return observations.colors.find((entry) => entry.value === hex);
}

describe('observeFigmaJson', () => {
  it('reads colors, type, radii, spacing, shadows and components from a Figma file', () => {
    const file = {
      name: 'Brand',
      styles: {
        'S:brand': { name: 'Brand/Primary', styleType: 'FILL' },
        'S:body': { name: 'Body/Regular', styleType: 'TEXT' },
      },
      document: {
        type: 'DOCUMENT',
        children: [
          {
            type: 'CANVAS',
            backgroundColor: float('#E5E5E5'),
            children: [
              {
                type: 'FRAME',
                name: 'Landing',
                fills: solid('#FFFFFF'),
                layoutMode: 'VERTICAL',
                itemSpacing: 16,
                paddingLeft: 24,
                paddingRight: 24,
                paddingTop: 24,
                paddingBottom: 24,
                children: [
                  {
                    type: 'TEXT',
                    characters: '안녕하세요 Studio',
                    style: { fontFamily: 'Pretendard', fontSize: 16 },
                    styles: { text: 'S:body' },
                    fills: solid('#212529'),
                  },
                  {
                    type: 'COMPONENT_SET',
                    name: 'Button',
                    componentPropertyDefinitions: {
                      Size: { type: 'VARIANT', variantOptions: ['sm', 'md'] },
                      Style: { type: 'VARIANT', variantOptions: ['primary', 'ghost'] },
                      'Label#1:0': { type: 'TEXT', defaultValue: 'OK' },
                    },
                    children: [
                      {
                        type: 'COMPONENT',
                        name: 'Size=sm, Style=primary',
                        cornerRadius: 6,
                        fills: solid('#E8590C'),
                        styles: { fill: 'S:brand' },
                        effects: [
                          {
                            type: 'DROP_SHADOW',
                            color: { r: 0, g: 0, b: 0, a: 0.2 },
                            offset: { x: 0, y: 2 },
                            radius: 4,
                            spread: 0,
                          },
                        ],
                      },
                      {
                        type: 'COMPONENT',
                        name: 'Size=md, Style=ghost',
                        cornerRadius: 6,
                        strokes: solid('#E8590C'),
                        strokeWeight: 1,
                      },
                    ],
                  },
                  {
                    type: 'COMPONENT_SET',
                    name: 'Badge',
                    children: [{ name: 'Tone=info' }, { name: 'Tone=danger' }],
                  },
                  { type: 'RECTANGLE', visible: false, fills: solid('#2F9E44') },
                  { type: 'RECTANGLE', opacity: 0.2, fills: solid('#1971C2') },
                ],
              },
            ],
          },
        ],
      },
    };

    const observations = observeFigmaJson(file, 'brand.fig.json');

    expect(color(observations, '#E8590C')).toMatchObject({
      count: 2,
      roles: ['fill', 'border'],
      names: ['Brand/Primary'],
      origins: ['brand.fig.json'],
    });
    expect(color(observations, '#FFFFFF')?.roles).toEqual(['background']);
    expect(color(observations, '#212529')?.roles).toEqual(['text']);
    expect(observations.colors.map((entry) => entry.value).sort()).toEqual([
      '#212529',
      '#E8590C',
      '#FFFFFF',
    ]);
    expect(observations.fontFamilies).toMatchObject([
      { value: 'Pretendard', names: ['Body/Regular'] },
    ]);
    expect(observations.fontSizes.map((entry) => entry.value)).toEqual([16]);
    expect(observations.radii).toMatchObject([{ value: 6, count: 2 }]);
    expect(observations.spacings.map((entry) => entry.value).sort()).toEqual([16, 24]);
    expect(observations.shadows.map((entry) => entry.value)).toEqual([
      '0 2px 4px rgba(0, 0, 0, 0.2)',
    ]);
    expect(observations.components).toEqual([
      {
        name: 'Button',
        variants: { Size: ['sm', 'md'], Style: ['primary', 'ghost'] },
        origins: ['brand.fig.json'],
      },
      { name: 'Badge', variants: { Tone: ['info', 'danger'] }, origins: ['brand.fig.json'] },
    ]);
    expect(observations.scripts).toEqual({ hangul: 5, kana: 0, latin: 6 });
    expect(observations.sources).toEqual([
      { kind: 'figma', origin: 'brand.fig.json', note: expect.stringContaining('Figma file') },
    ]);
  });

  it('reads Figma variables in the default mode and follows aliases', () => {
    const variables = {
      status: 200,
      error: false,
      meta: {
        variableCollections: { 'VC:1': { defaultModeId: '1:1' } },
        variables: {
          'V:1': {
            name: 'color/brand/500',
            variableCollectionId: 'VC:1',
            resolvedType: 'COLOR',
            scopes: ['ALL_SCOPES'],
            valuesByMode: { '1:0': float('#FFD8A8'), '1:1': float('#E8590C') },
          },
          'V:2': {
            name: 'color/action/primary',
            variableCollectionId: 'VC:1',
            resolvedType: 'COLOR',
            scopes: ['ALL_FILLS'],
            valuesByMode: { '1:1': { type: 'VARIABLE_ALIAS', id: 'V:1' } },
          },
          'V:3': {
            name: 'ink',
            variableCollectionId: 'VC:1',
            resolvedType: 'COLOR',
            scopes: ['TEXT_FILL'],
            valuesByMode: { '1:1': float('#212529') },
          },
          'V:4': {
            name: 'radius/md',
            variableCollectionId: 'VC:1',
            resolvedType: 'FLOAT',
            scopes: ['ALL_SCOPES'],
            valuesByMode: { '1:1': 8 },
          },
          'V:5': {
            name: 'pill',
            variableCollectionId: 'VC:1',
            resolvedType: 'FLOAT',
            scopes: ['CORNER_RADIUS'],
            valuesByMode: { '1:1': 1000 },
          },
          'V:6': {
            name: 'space/lg',
            variableCollectionId: 'VC:1',
            resolvedType: 'FLOAT',
            scopes: ['GAP'],
            valuesByMode: { '1:1': 24 },
          },
          'V:7': {
            name: 'font/family/sans',
            variableCollectionId: 'VC:1',
            resolvedType: 'STRING',
            scopes: ['FONT_FAMILY'],
            valuesByMode: { '1:1': 'Pretendard' },
          },
        },
      },
    };

    const observations = observeFigmaJson(variables, 'variables.json');

    expect(color(observations, '#E8590C')?.names).toEqual([
      'color/brand/500',
      'color/action/primary',
    ]);
    expect(color(observations, '#FFD8A8')).toBeUndefined();
    expect(color(observations, '#212529')).toMatchObject({ roles: ['text'], names: ['ink'] });
    expect(observations.radii.map((entry) => entry.value)).toEqual([8, 9999]);
    expect(observations.spacings).toMatchObject([{ value: 24, names: ['space/lg'] }]);
    expect(observations.fontFamilies.map((entry) => entry.value)).toEqual(['Pretendard']);
    expect(observations.sources[0]?.note).toContain('read 7 of 7 variables');
  });

  it('reads DTCG and Tokens Studio tokens and resolves references', () => {
    const dtcg = {
      $metadata: { tokenSetOrder: ['global'] },
      color: {
        $type: 'color',
        brand: { $value: '#e8590c' },
        text: { $value: '{color.ink}' },
        ink: { $value: '#212529' },
        overlay: { $value: '#00000033' },
      },
      radius: { md: { $type: 'dimension', $value: '6px' } },
      spacing: { $type: 'dimension', lg: { $value: { value: 1.5, unit: 'rem' } } },
      font: { body: { $type: 'fontFamily', $value: ['Pretendard', 'sans-serif'] } },
      shadow: {
        card: {
          $type: 'shadow',
          $value: {
            offsetX: '0px',
            offsetY: '4px',
            blur: '12px',
            spread: '0px',
            color: '#0000001F',
          },
        },
      },
    };
    const tokensStudio = {
      global: {
        primary: { value: '#E8590C', type: 'color' },
        rounded: { sm: { value: '4', type: 'borderRadius' } },
      },
    };

    const observations = observeFigmaJson(dtcg, 'tokens.json');
    const studio = observeFigmaJson(tokensStudio, 'studio.json');

    expect(color(observations, '#E8590C')?.names).toEqual(['color.brand']);
    expect(color(observations, '#212529')).toMatchObject({
      roles: ['text'],
      names: ['color.text', 'color.ink'],
    });
    expect(color(observations, '#000000')).toBeUndefined();
    expect(observations.radii.map((entry) => entry.value)).toEqual([6]);
    expect(observations.spacings.map((entry) => entry.value)).toEqual([24]);
    expect(observations.fontFamilies.map((entry) => entry.value)).toEqual(['Pretendard']);
    expect(observations.shadows.map((entry) => entry.value)).toEqual(['0 4px 12px #0000001F']);
    expect(color(studio, '#E8590C')?.names).toEqual(['global.primary']);
    expect(studio.radii).toMatchObject([{ value: 4, names: ['global.rounded.sm'] }]);
  });
});

const LIGHT = [0xf8, 0xf9, 0xfa];
const ORANGE = [0xe8, 0x59, 0x0c];
const DARK = [0x21, 0x25, 0x29];
const ADAM7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
];

// A 100x100 page: 57‰ orange button, 20‰ dark text, the rest light background.
function screenshot(x: number, y: number): number[] {
  if (x >= 10 && x < 40 && y >= 9 && y < 28) return ORANGE;
  if (x >= 10 && x < 50 && y >= 49 && y < 54) return DARK;
  return LIGHT;
}

function crc32(bytes: Buffer): number {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])));
  return Buffer.concat([head, data, crc]);
}

function predict(filter: number, left: number, up: number, upLeft: number): number {
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >> 1;
  if (filter === 4) {
    const p = left + up - upLeft;
    const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - upLeft)];
    return a <= b && a <= c ? left : b <= c ? up : upLeft;
  }
  return 0;
}

function encodePng(options: {
  colorType: number;
  bitDepth?: number;
  pixel: (x: number, y: number) => number[];
  palette?: number[][];
  transparency?: number[];
  interlace?: boolean;
  filtered?: boolean;
}): Buffer {
  const size = 100;
  const bitDepth = options.bitDepth ?? 8;
  const channels = options.pixel(0, 0).length;
  const distance = Math.max(1, (channels * bitDepth) / 8);
  const rows: number[] = [];
  for (const [x0, y0, dx, dy] of options.interlace ? ADAM7 : [[0, 0, 1, 1]]) {
    let previous: number[] | undefined;
    for (let y = y0!, row = 0; y < size; y += dy!, row++) {
      const samples: number[] = [];
      for (let x = x0!; x < size; x += dx!) samples.push(...options.pixel(x, y));
      const raw: number[] = [];
      for (let i = 0; i < samples.length; i += 8 / bitDepth) {
        const group = samples.slice(i, i + 8 / bitDepth);
        raw.push(group.reduce((byte, value, k) => byte | (value << (8 - bitDepth * (k + 1))), 0));
      }
      const filter = options.filtered ? row % 5 : 0;
      rows.push(
        filter,
        ...raw.map((value, i) => {
          const left = i >= distance ? raw[i - distance]! : 0;
          const upLeft = previous && i >= distance ? previous[i - distance]! : 0;
          return (value - predict(filter, left, previous?.[i] ?? 0, upLeft)) & 255;
        }),
      );
      previous = raw;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(bitDepth, 8);
  header.writeUInt8(options.colorType, 9);
  header.writeUInt8(options.interlace ? 1 : 0, 12);
  const data = deflateSync(Buffer.from(rows));
  const middle = Math.floor(data.length / 2);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    ...(options.palette ? [chunk('PLTE', Buffer.from(options.palette.flat()))] : []),
    ...(options.transparency ? [chunk('tRNS', Buffer.from(options.transparency))] : []),
    // Split the data so the decoder has to join IDAT chunks.
    chunk('IDAT', data.subarray(0, middle)),
    chunk('IDAT', data.subarray(middle)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function expectScreenshotColors(observations: DesignObservations): void {
  expect(observations.colors.map(({ value, roles }) => ({ value, roles }))).toEqual([
    { value: '#F8F9FA', roles: ['background'] },
    { value: '#E8590C', roles: ['fill'] },
    { value: '#212529', roles: ['text'] },
  ]);
  expect(observations.fontFamilies).toEqual([]);
  expect(observations.radii).toEqual([]);
  expect(observations.sources[0]).toMatchObject({ kind: 'image', origin: 'page.png' });
  expect(observations.sources[0]?.note).toContain('cannot be read reliably from pixels');
}

describe('observeImage', () => {
  it('finds background, fill and text colors in an RGB PNG that uses every filter type', () => {
    const observations = observeImage(
      encodePng({ colorType: 2, pixel: screenshot, filtered: true }),
      'page.png',
    );

    expectScreenshotColors(observations);
    expect(observations.colors.map((entry) => entry.count)).toEqual([923, 57, 20]);
  });

  it('decodes an interlaced RGB PNG', () => {
    const observations = observeImage(
      encodePng({ colorType: 2, pixel: screenshot, interlace: true, filtered: true }),
      'page.png',
    );

    expectScreenshotColors(observations);
    expect(observations.sources[0]?.note).toContain('interlaced');
  });

  it('skips transparent pixels in an RGBA PNG', () => {
    const observations = observeImage(
      encodePng({
        colorType: 6,
        pixel: (x, y) => (x >= 90 ? [0, 0, 0, 0] : [...screenshot(x, y), 255]),
        filtered: true,
      }),
      'page.png',
    );

    expectScreenshotColors(observations);
    expect(observations.colors.map((entry) => entry.count)).toEqual([914, 63, 22]);
  });

  it('reads a 4-bit palette PNG with a transparent palette entry', () => {
    const palette = [LIGHT, ORANGE, DARK, [0, 0, 0]];
    const observations = observeImage(
      encodePng({
        colorType: 3,
        bitDepth: 4,
        palette,
        transparency: [255, 255, 255, 0],
        pixel: (x, y) => [x >= 90 ? 3 : palette.indexOf(screenshot(x, y))],
      }),
      'page.png',
    );

    expectScreenshotColors(observations);
  });

  it('returns a note instead of values for a JPEG', () => {
    const observations = observeImage(
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46]),
      'page.jpg',
    );

    expect(observations.colors).toEqual([]);
    expect(observations.sources).toEqual([
      { kind: 'image', origin: 'page.jpg', note: expect.stringContaining('Convert it to PNG') },
    ]);
  });

  it('returns a note for a truncated PNG', () => {
    const png = encodePng({ colorType: 2, pixel: screenshot });
    const observations = observeImage(png.subarray(0, 60), 'page.png');

    expect(observations.colors).toEqual([]);
    expect(observations.sources[0]?.note).toContain('could not be decoded');
  });
});
