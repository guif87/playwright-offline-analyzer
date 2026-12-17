import { inflateRawSync } from 'node:zlib';

export type ZipEntry = { name: string; data: Buffer };

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 100_000;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

function findEndRecord(bytes: Buffer): number {
  const start = Math.max(0, bytes.length - 22 - 65_535);
  for (let i = bytes.length - 22; i >= start; i--) {
    if (bytes.readUInt32LE(i) === EOCD) return i;
  }
  throw new Error('Invalid or truncated ZIP: end-of-central-directory record not found');
}

/** Reads classic ZIP archives without a ZIP package. ZIP64 and encrypted entries are rejected. */
export function readZip(bytes: Buffer): ZipEntry[] {
  const end = findEndRecord(bytes);
  const disk = bytes.readUInt16LE(end + 4);
  const centralDisk = bytes.readUInt16LE(end + 6);
  const diskCount = bytes.readUInt16LE(end + 8);
  const count = bytes.readUInt16LE(end + 10);
  const centralSize = bytes.readUInt32LE(end + 12);
  const centralOffset = bytes.readUInt32LE(end + 16);
  const commentLength = bytes.readUInt16LE(end + 20);
  if (end + 22 + commentLength > bytes.length) throw new Error('Truncated ZIP comment');
  if (disk !== 0 || centralDisk !== 0 || diskCount !== count) throw new Error('Multi-disk ZIP archives are not supported');
  if (count === 0xffff || centralSize === 0xffffffff || centralOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported yet');
  if (count > MAX_ENTRIES) throw new Error(`ZIP has too many entries (${count})`);
  if (centralOffset + centralSize > end) throw new Error('Truncated ZIP central directory');

  const entries: ZipEntry[] = [];
  let cursor = centralOffset;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== CENTRAL) throw new Error(`Invalid central directory entry ${i}`);
    const flags = bytes.readUInt16LE(cursor + 8);
    const method = bytes.readUInt16LE(cursor + 10);
    const expectedCrc = bytes.readUInt32LE(cursor + 16);
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLength = bytes.readUInt16LE(cursor + 28);
    const extraLength = bytes.readUInt16LE(cursor + 30);
    const entryCommentLength = bytes.readUInt16LE(cursor + 32);
    const localOffset = bytes.readUInt32LE(cursor + 42);
    const headerEnd = cursor + 46 + nameLength + extraLength + entryCommentLength;
    if (headerEnd > bytes.length) throw new Error(`Truncated central directory entry ${i}`);
    const name = bytes.toString(flags & 0x800 ? 'utf8' : 'latin1', cursor + 46, cursor + 46 + nameLength);
    cursor = headerEnd;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error(`Encrypted ZIP entry is unsupported: ${name}`);
    if (uncompressedSize > MAX_ENTRY_BYTES) throw new Error(`ZIP entry exceeds 512 MiB safety limit: ${name}`);
    if (method !== 0 && method !== 8) throw new Error(`Unsupported ZIP compression method ${method}: ${name}`);
    if (localOffset + 30 > bytes.length || bytes.readUInt32LE(localOffset) !== LOCAL) throw new Error(`Invalid local header: ${name}`);
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) throw new Error(`Truncated ZIP entry data: ${name}`);
    const compressed = bytes.subarray(dataStart, dataEnd);
    const data = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed, { maxOutputLength: MAX_ENTRY_BYTES });
    if (data.length !== uncompressedSize) throw new Error(`Uncompressed size mismatch: ${name}`);
    if (crc32(data) !== expectedCrc) throw new Error(`CRC mismatch: ${name}`);
    entries.push({ name, data });
  }
  return entries;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
