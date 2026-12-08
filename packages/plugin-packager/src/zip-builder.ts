import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { ZipArchiveEntry, ZipBuildResult, ZipInputEntry } from './types.js';

export const DETERMINISTIC_ZIP_TIMESTAMP_ISO = '2026-12-08T00:00:00Z';
const [year, month, day] = DETERMINISTIC_ZIP_TIMESTAMP_ISO.slice(0, 10).split('-').map(Number) as [
  number,
  number,
  number,
];
export const DETERMINISTIC_DOS_DATE = ((year - 1980) << 9) | (month << 5) | day;
// DOS time for 00:00:00
export const DETERMINISTIC_DOS_TIME = 0x0000;

export const UNIX_MODE_REGULAR = 0o100644;
export const UNIX_MODE_EXECUTABLE = 0o100755;

const LOCAL_FILE_HEADER_SIG = 0x04034b50;
const CENTRAL_DIR_HEADER_SIG = 0x02014b50;
const EOCD_SIG = 0x06054b50;
const FLAG_UTF8 = 0x0800;
const VERSION_MADE_BY_UNIX = (3 << 8) | 20;
const VERSION_NEEDED = 20;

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

export function computeCrc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    const byte = data[i] ?? 0;
    c = (CRC32_TABLE[(c ^ byte) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function normalizeArchivePath(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized || normalized.endsWith('/')) {
    throw new Error(`Invalid archive entry path: "${rawPath}"`);
  }
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Unsafe archive entry path: "${rawPath}"`);
    }
    if (seg === '__MACOSX' || seg === '.DS_Store' || seg.startsWith('._')) {
      throw new Error(`macOS metadata entry forbidden in deterministic archive: "${rawPath}"`);
    }
  }
  return normalized;
}

function hasExecutableShebang(buf: Buffer): boolean {
  return buf.length >= 2 && buf[0] === 0x23 && buf[1] === 0x21;
}

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Builds a deterministic, reproducible ZIP archive buffer:
 * - Sorted relative POSIX paths
 * - Fixed timestamp (DETERMINISTIC_ZIP_TIMESTAMP_ISO)
 * - Normalized Unix permissions (0644 / 0755)
 * - Zero macOS xattrs or resource forks
 */
export function buildDeterministicZipBuffer(entries: readonly ZipInputEntry[]): {
  buffer: Buffer;
  sortedPaths: string[];
} {
  const seen = new Set<string>();
  const normalized = entries.map((entry) => {
    const archivePath = normalizeArchivePath(entry.archivePath);
    if (seen.has(archivePath)) {
      throw new Error(`Duplicate archive entry path: "${archivePath}"`);
    }
    seen.add(archivePath);
    return {
      archivePath,
      content: entry.content,
      executable: entry.executable ?? hasExecutableShebang(entry.content),
    };
  });

  normalized.sort((a, b) => compareCodeUnits(a.archivePath, b.archivePath));

  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of normalized) {
    const nameBuf = Buffer.from(entry.archivePath, 'utf8');
    const crc = computeCrc32(entry.content);
    const uncompressedSize = entry.content.length;

    let compressionMethod = 0;
    let compressedData = entry.content;
    if (uncompressedSize > 0) {
      const deflated = deflateRawSync(entry.content, { level: 9 });
      if (deflated.length < uncompressedSize) {
        compressionMethod = 8;
        compressedData = deflated;
      }
    }

    const compressedSize = compressedData.length;
    const unixMode = entry.executable ? UNIX_MODE_EXECUTABLE : UNIX_MODE_REGULAR;

    // Local file header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(LOCAL_FILE_HEADER_SIG, 0);
    lfh.writeUInt16LE(VERSION_NEEDED, 4);
    lfh.writeUInt16LE(FLAG_UTF8, 6);
    lfh.writeUInt16LE(compressionMethod, 8);
    lfh.writeUInt16LE(DETERMINISTIC_DOS_TIME, 10);
    lfh.writeUInt16LE(DETERMINISTIC_DOS_DATE, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compressedSize, 18);
    lfh.writeUInt32LE(uncompressedSize, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28); // extra field length

    localChunks.push(lfh, nameBuf, compressedData);

    // Central directory header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(CENTRAL_DIR_HEADER_SIG, 0);
    cdh.writeUInt16LE(VERSION_MADE_BY_UNIX, 4);
    cdh.writeUInt16LE(VERSION_NEEDED, 6);
    cdh.writeUInt16LE(FLAG_UTF8, 8);
    cdh.writeUInt16LE(compressionMethod, 10);
    cdh.writeUInt16LE(DETERMINISTIC_DOS_TIME, 12);
    cdh.writeUInt16LE(DETERMINISTIC_DOS_DATE, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compressedSize, 20);
    cdh.writeUInt32LE(uncompressedSize, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30); // extra len
    cdh.writeUInt16LE(0, 32); // comment len
    cdh.writeUInt16LE(0, 34); // disk number start
    cdh.writeUInt16LE(0, 36); // internal attrs
    cdh.writeUInt32LE((unixMode << 16) >>> 0, 38); // external attrs
    cdh.writeUInt32LE(offset, 42); // relative offset of local header

    centralChunks.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + compressedSize;
  }

  const centralDirBuf = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(EOCD_SIG, 0);
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // central dir start disk
  eocd.writeUInt16LE(normalized.length, 8);
  eocd.writeUInt16LE(normalized.length, 10);
  eocd.writeUInt32LE(centralDirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return {
    buffer: Buffer.concat([...localChunks, centralDirBuf, eocd]),
    sortedPaths: normalized.map((item) => item.archivePath),
  };
}

export function writeDeterministicZip(
  entries: readonly ZipInputEntry[],
  outputPath: string,
): ZipBuildResult {
  const absOut = path.resolve(outputPath);
  const { buffer, sortedPaths } = buildDeterministicZipBuffer(entries);
  mkdirSync(path.dirname(absOut), { recursive: true });
  writeFileSync(absOut, buffer);

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  return {
    archivePath: absOut,
    sizeBytes: buffer.length,
    sha256,
    fileCount: sortedPaths.length,
    entries: sortedPaths,
  };
}

/**
 * Pure Node ZIP parser: reads and inflates all entries directly from raw archive bytes
 * and verifies CRC-32 checksums.
 */
export function readZipEntries(zipInput: Buffer | string): ZipArchiveEntry[] {
  const buf = typeof zipInput === 'string' ? readFileSync(zipInput) : zipInput;
  if (buf.length < 22) {
    throw new Error('Invalid ZIP buffer: shorter than EOCD record (22 bytes).');
  }

  // Locate End of Central Directory (scan backwards up to max 65557 bytes)
  const minPos = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= minPos; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory signature not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const centralDirOffset = buf.readUInt32LE(eocdPos + 16);

  const results: ZipArchiveEntry[] = [];
  let cursor = centralDirOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buf.length || buf.readUInt32LE(cursor) !== CENTRAL_DIR_HEADER_SIG) {
      throw new Error(`Corrupt ZIP central directory header at entry ${i} (offset ${cursor}).`);
    }

    const compressionMethod = buf.readUInt16LE(cursor + 10);
    const dosTime = buf.readUInt16LE(cursor + 12);
    const dosDate = buf.readUInt16LE(cursor + 14);
    const crc32Expected = buf.readUInt32LE(cursor + 16);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const externalAttrs = buf.readUInt32LE(cursor + 38);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const archivePath = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (
      localHeaderOffset + 30 > buf.length ||
      buf.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIG
    ) {
      throw new Error(`Corrupt ZIP local file header for "${archivePath}".`);
    }

    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);

    let content: Buffer;
    if (compressionMethod === 0) {
      content = Buffer.from(rawSlice);
    } else if (compressionMethod === 8) {
      content = inflateRawSync(rawSlice);
    } else {
      throw new Error(
        `Unsupported ZIP compression method ${compressionMethod} for "${archivePath}".`,
      );
    }

    const actualCrc = computeCrc32(content);
    if (actualCrc !== crc32Expected) {
      throw new Error(
        `CRC-32 mismatch for "${archivePath}": expected ${crc32Expected.toString(16)}, got ${actualCrc.toString(16)}`,
      );
    }

    results.push({
      archivePath,
      content,
      compressedSize,
      uncompressedSize,
      crc32: actualCrc,
      compressionMethod,
      dosTime,
      dosDate,
      unixMode: (externalAttrs >>> 16) & 0xffff,
    });
  }

  return results;
}

/**
 * Safely extracts a ZIP archive to a target directory with path-traversal protection
 * and Unix permission restoration.
 */
export function extractZipArchive(zipInput: Buffer | string, targetDir: string): string[] {
  const destRoot = path.resolve(targetDir);
  mkdirSync(destRoot, { recursive: true });
  const entries = readZipEntries(zipInput);
  const extractedFiles: string[] = [];

  for (const entry of entries) {
    if (entry.archivePath.endsWith('/')) continue;
    const safeRel = normalizeArchivePath(entry.archivePath);
    const outPath = path.resolve(destRoot, safeRel);
    if (!outPath.startsWith(`${destRoot}${path.sep}`)) {
      throw new Error(`Path traversal blocked while extracting "${entry.archivePath}".`);
    }
    mkdirSync(path.dirname(outPath), { recursive: true });
    writeFileSync(outPath, entry.content);
    const permBits = entry.unixMode & 0o777;
    if (permBits !== 0) {
      chmodSync(outPath, permBits);
    }
    extractedFiles.push(outPath);
  }

  return extractedFiles;
}
