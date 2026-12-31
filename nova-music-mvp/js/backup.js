const BACKUP_FORMAT = "NOVA-MUSIC-BACKUP";
const BACKUP_VERSION = 1;
const ZIP_LOCAL = 0x04034b50;
const ZIP_CENTRAL = 0x02014b50;
const ZIP_END = 0x06054b50;
const CHUNK_SIZE = 1024 * 1024;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crcUpdate(crc, bytes) {
  let value = crc;
  for (let i = 0; i < bytes.length; i++) value = CRC_TABLE[(value ^ bytes[i]) & 0xff] ^ (value >>> 8);
  return value >>> 0;
}

async function crc32(blob) {
  let crc = 0xffffffff;
  for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + CHUNK_SIZE).arrayBuffer());
    crc = crcUpdate(crc, bytes);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  };
}

function u16(view, offset, value) { view.setUint16(offset, value, true); }
function u32(view, offset, value) { view.setUint32(offset, value >>> 0, true); }

function createLocalHeader(entry, stamp) {
  const name = new TextEncoder().encode(entry.name);
  const bytes = new Uint8Array(30 + name.length);
  const view = new DataView(bytes.buffer);
  u32(view, 0, ZIP_LOCAL);
  u16(view, 4, 20);
  u16(view, 6, 0x0800); // UTF-8 filename
  u16(view, 8, 0); // STORE: no compression
  u16(view, 10, stamp.time);
  u16(view, 12, stamp.date);
  u32(view, 14, entry.crc);
  u32(view, 18, entry.size);
  u32(view, 22, entry.size);
  u16(view, 26, name.length);
  u16(view, 28, 0);
  bytes.set(name, 30);
  return bytes;
}

function createCentralHeader(entry, stamp) {
  const name = new TextEncoder().encode(entry.name);
  const bytes = new Uint8Array(46 + name.length);
  const view = new DataView(bytes.buffer);
  u32(view, 0, ZIP_CENTRAL);
  u16(view, 4, 20);
  u16(view, 6, 20);
  u16(view, 8, 0x0800);
  u16(view, 10, 0);
  u16(view, 12, stamp.time);
  u16(view, 14, stamp.date);
  u32(view, 16, entry.crc);
  u32(view, 20, entry.size);
  u32(view, 24, entry.size);
  u16(view, 28, name.length);
  u16(view, 30, 0);
  u16(view, 32, 0);
  u16(view, 34, 0);
  u16(view, 36, 0);
  u32(view, 38, 0);
  u32(view, 42, entry.localOffset);
  bytes.set(name, 46);
  return bytes;
}

async function makeZip(entries) {
  if (entries.length > 65535) throw new Error("This library has too many files for this backup format.");
  const stamp = dosDateTime();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    if (entry.size > 0xffffffff || offset > 0xffffffff) throw new Error("This backup exceeds the supported 4 GB ZIP limit.");
    entry.localOffset = offset;
    const header = createLocalHeader(entry, stamp);
    localParts.push(header, entry.blob);
    offset += header.length + entry.size;
    centralParts.push(createCentralHeader(entry, stamp));
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  if (offset > 0xffffffff || centralSize > 0xffffffff) throw new Error("This backup is too large for standard ZIP format.");
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  u32(view, 0, ZIP_END);
  u16(view, 4, 0);
  u16(view, 6, 0);
  u16(view, 8, entries.length);
  u16(view, 10, entries.length);
  u32(view, 12, centralSize);
  u32(view, 16, offset);
  u16(view, 20, 0);
  return new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
}

export async function createBackupArchive(songs, getAudio) {
  if (!Array.isArray(songs) || songs.length === 0) throw new Error("There are no songs to back up.");

  const audioEntries = [];
  const manifestSongs = [];
  let totalAudioBytes = 0;

  for (let index = 0; index < songs.length; index++) {
    const song = songs[index];
    const blob = await getAudio(song.id);
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new Error(`The audio for “${song.title || "a song"}” is missing. Re-import it before creating a backup.`);
    }
    const audioPath = `audio/${String(index + 1).padStart(5, "0")}.bin`;
    const checksum = await crc32(blob);
    const metadata = {
      ...song,
      audioPath,
      audioType: blob.type || "application/octet-stream",
      audioSize: blob.size,
      audioCrc: checksum
    };
    manifestSongs.push(metadata);
    audioEntries.push({ name: audioPath, blob, size: blob.size, crc: checksum });
    totalAudioBytes += blob.size;
  }

  const manifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    app: "NOVA MUSIC",
    songCount: manifestSongs.length,
    totalAudioBytes,
    songs: manifestSongs
  };
  const manifestBlob = new Blob([JSON.stringify(manifest, null, 2)], { type: "application/json" });
  const manifestEntry = { name: "manifest.json", blob: manifestBlob, size: manifestBlob.size, crc: await crc32(manifestBlob) };
  return makeZip([manifestEntry, ...audioEntries]);
}

async function readBlobRange(blob, start, end) {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

async function readZipEntries(file) {
  if (!(file instanceof Blob) || file.size < 22) throw new Error("This file is not a valid NOVA MUSIC backup.");
  const tailStart = Math.max(0, file.size - 22 - 65535);
  const tail = await readBlobRange(file, tailStart, file.size);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
  let endOffset = -1;

  for (let i = tail.length - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === ZIP_END) {
      const commentLength = tailView.getUint16(i + 20, true);
      if (i + 22 + commentLength === tail.length) { endOffset = i; break; }
    }
  }
  if (endOffset < 0) throw new Error("The backup archive is incomplete or invalid.");

  const disk = tailView.getUint16(endOffset + 4, true);
  const centralDisk = tailView.getUint16(endOffset + 6, true);
  const diskCount = tailView.getUint16(endOffset + 8, true);
  const totalCount = tailView.getUint16(endOffset + 10, true);
  const centralSize = tailView.getUint32(endOffset + 12, true);
  const centralOffset = tailView.getUint32(endOffset + 16, true);
  if (disk !== 0 || centralDisk !== 0 || diskCount !== totalCount) throw new Error("Multi-part ZIP backups are not supported.");
  if (totalCount === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) throw new Error("ZIP64 backups are not supported by this version.");
  if (centralOffset + centralSize > file.size) throw new Error("The backup archive directory is damaged.");

  const directory = await readBlobRange(file, centralOffset, centralOffset + centralSize);
  const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const entries = new Map();
  let cursor = 0;

  for (let index = 0; index < totalCount; index++) {
    if (cursor + 46 > directory.length || view.getUint32(cursor, true) !== ZIP_CENTRAL) throw new Error("The backup file list is damaged.");
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const size = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const recordLength = 46 + nameLength + extraLength + commentLength;
    if (cursor + recordLength > directory.length) throw new Error("The backup file list is truncated.");
    if (flags & 1) throw new Error("Encrypted backup files are not supported.");
    if (method !== 0 || compressedSize !== size) throw new Error("This backup uses an unsupported compression method.");
    const nameBytes = directory.subarray(cursor + 46, cursor + 46 + nameLength);
    const name = new TextDecoder().decode(nameBytes);
    if (entries.has(name)) throw new Error("The backup contains duplicate file names.");

    const localHeader = await readBlobRange(file, localOffset, localOffset + 30);
    if (localHeader.length !== 30 || new DataView(localHeader.buffer, localHeader.byteOffset, 30).getUint32(0, true) !== ZIP_LOCAL) {
      throw new Error("A backup audio entry is damaged.");
    }
    const localView = new DataView(localHeader.buffer, localHeader.byteOffset, 30);
    const localNameLength = localView.getUint16(26, true);
    const localExtraLength = localView.getUint16(28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    if (dataStart + size > file.size) throw new Error("A backup audio file is truncated.");
    entries.set(name, { blob: file.slice(dataStart, dataStart + size), size, crc });
    cursor += recordLength;
  }
  return entries;
}

export async function readBackupArchive(file) {
  const entries = await readZipEntries(file);
  const manifestEntry = entries.get("manifest.json");
  if (!manifestEntry) throw new Error("This ZIP does not contain a NOVA MUSIC backup manifest.");
  if (await crc32(manifestEntry.blob) !== manifestEntry.crc) throw new Error("The backup manifest failed its integrity check.");

  let manifest;
  try { manifest = JSON.parse(await manifestEntry.blob.text()); }
  catch { throw new Error("The backup manifest is unreadable."); }
  if (manifest?.format !== BACKUP_FORMAT || manifest?.version !== BACKUP_VERSION || !Array.isArray(manifest.songs)) {
    throw new Error("This is not a supported NOVA MUSIC backup.");
  }
  if (manifest.songs.length > 10000) throw new Error("The backup contains an unsupported number of songs.");

  const ids = new Set();
  const records = [];
  for (const item of manifest.songs) {
    if (!item || typeof item.id !== "string" || !item.id || ids.has(item.id) || typeof item.audioPath !== "string") {
      throw new Error("The backup contains invalid song information.");
    }
    ids.add(item.id);
    const entry = entries.get(item.audioPath);
    if (!entry || entry.size !== item.audioSize || entry.crc !== (item.audioCrc >>> 0)) {
      throw new Error(`The audio backup for “${item.title || "a song"}” is missing or damaged.`);
    }
    if (await crc32(entry.blob) !== entry.crc) throw new Error(`The audio backup for “${item.title || "a song"}” failed its integrity check.`);
    const { audioPath, audioType, audioSize, audioCrc, ...song } = item;
    const audioBlob = new Blob([entry.blob], { type: audioType || "application/octet-stream" });
    records.push({ song, blob: audioBlob });
  }
  return { manifest, records };
}
