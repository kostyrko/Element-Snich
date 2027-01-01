// Reads single files out of a zip, without unpacking the rest. A video in it can be 50 MB.
import { constants } from "node:fs";
import { type FileHandle, open } from "node:fs/promises";
import { promisify } from "node:util";
import { inflateRaw } from "node:zlib";

export interface ZipEntry {
  name: string;
  /** 0 is stored as it is, 8 is made smaller. */
  method: number;
  packedSize: number;
  size: number;
  offset: number;
}

const END_SIZE = 22;
const MAX_COMMENT = 0xffff;
const MAX_LIST = 1_000_000;

async function readAt(file: FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await file.read(buffer, 0, length, position);
  if (bytesRead !== length) throw new Error("The zip file ends too early");
  return buffer;
}

async function readList(file: FileHandle): Promise<ZipEntry[]> {
  const { size } = await file.stat();
  const start = Math.max(0, size - END_SIZE - MAX_COMMENT);
  const tail = await readAt(file, start, size - start);
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0 || end + END_SIZE > tail.length) throw new Error("This is not a zip file");
  const count = tail.readUInt16LE(end + 10);
  const listSize = tail.readUInt32LE(end + 12);
  if (listSize > MAX_LIST) throw new Error("The zip file has too many files");
  const list = await readAt(file, tail.readUInt32LE(end + 16), listSize);

  const entries: ZipEntry[] = [];
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    if (list.readUInt32LE(at) !== 0x02014b50) throw new Error("The zip file is damaged");
    const nameEnd = at + 46 + list.readUInt16LE(at + 28);
    entries.push({
      name: list.toString("utf8", at + 46, nameEnd),
      method: list.readUInt16LE(at + 10),
      packedSize: list.readUInt32LE(at + 20),
      size: list.readUInt32LE(at + 24),
      offset: list.readUInt32LE(at + 42),
    });
    at = nameEnd + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
  }
  return entries;
}

/** Returns undefined when the zip has no such file. */
export async function readFromZip(
  path: string,
  name: string,
  maxSize: number,
): Promise<Buffer | undefined> {
  // Not through a link, which could lead out of the folder. Windows doesn't have this flag.
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const entry = (await readList(file)).find((item) => item.name === name);
    if (!entry) return undefined;
    if (Math.max(entry.size, entry.packedSize) > maxSize) throw new Error(`${name} is too big`);
    // The name and the extra part can have another length here than in the list.
    const start = await readAt(file, entry.offset, 30);
    const from = entry.offset + 30 + start.readUInt16LE(26) + start.readUInt16LE(28);
    const packed = await readAt(file, from, entry.packedSize);
    if (entry.method === 0) return packed;
    if (entry.method !== 8) throw new Error(`${name} is packed in a way that can't be read`);
    return await promisify(inflateRaw)(packed, { maxOutputLength: maxSize });
  } finally {
    await file.close();
  }
}
