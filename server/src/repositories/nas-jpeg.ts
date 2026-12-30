import { open } from 'node:fs/promises';

const mib = 1024 * 1024;
let reserved = 0;

export async function readNasJpeg(path: string): Promise<Buffer | undefined> {
  if (process.env.IMMICH_NAS_JPEG_PREFETCH !== 'true' || !path.startsWith('/external/') || !/\.jpe?g$/i.test(path)) {
    return;
  }
  const file = await open(path, 'r');
  try {
    const before = await file.stat();
    const size = before.size;
    if (!before.isFile() || size < 4 * mib || size > 32 * mib || reserved + size > 96 * mib) {
      return;
    }
    reserved += size;
    try {
      const data = Buffer.allocUnsafe(size);
      const stride = Math.ceil(size / 3);
      const reads = await Promise.allSettled(
        [0, stride, 2 * stride].map(async (offset) => {
          const length = Math.min(stride, size - offset);
          const result = await file.read(data, offset, length, offset);
          return result.bytesRead === length;
        }),
      );
      if (reads.some((read) => read.status === 'rejected' || !read.value) || data.readUInt16BE(0) !== 0xffd8) {
        return;
      }
      const after = await file.stat();
      if (before.mtimeMs !== after.mtimeMs || before.size !== after.size) {
        throw new Error('External JPEG changed while reading');
      }
      return data;
    } finally {
      reserved -= size;
    }
  } finally {
    await file.close();
  }
}
