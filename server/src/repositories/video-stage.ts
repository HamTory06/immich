import { type FileHandle, mkdtemp, open, rm, stat, statfs } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const mib = 1024 * 1024;
const chunk = 4 * mib;
let tail = Promise.resolve();

async function copyVideo(source: FileHandle, target: FileHandle, size: number) {
  let offset = 0;
  const pump = async () => {
    const buffer = Buffer.allocUnsafe(chunk);
    while (offset < size) {
      const start = offset;
      offset += chunk;
      const length = Math.min(chunk, size - start);
      let done = 0;
      while (done < length) {
        const { bytesRead } = await source.read(buffer, done, length - done, start + done);
        if (!bytesRead) {
          throw new Error('External video ended before its recorded size');
        }
        done += bytesRead;
      }
      done = 0;
      while (done < length) {
        const { bytesWritten } = await target.write(buffer, done, length - done, start + done);
        if (!bytesWritten) {
          throw new Error('Failed to write staged video');
        }
        done += bytesWritten;
      }
    }
  };
  const results = await Promise.allSettled([pump(), pump(), pump()]);
  for (const result of results) {
    if (result.status === 'rejected') {
      throw result.reason;
    }
  }
}

export async function withVideoStage<T>(path: string, processFile: (input: string) => Promise<T>): Promise<T> {
  if (process.env.IMMICH_STAGE_NAS_VIDEO !== 'true' || !path.startsWith('/external/')) {
    return processFile(path);
  }
  const original = await stat(path);
  if (!original.isFile() || original.size < 128 * mib) {
    return processFile(path);
  }
  const previous = tail;
  const { promise, resolve } = Promise.withResolvers<void>();
  tail = promise;
  await previous;
  try {
    const space = await statfs(tmpdir());
    if (original.size > 24 * 1024 * mib || space.bavail * space.bsize < original.size + 12 * 1024 * mib) {
      return await processFile(path);
    }
    const directory = await mkdtemp(join(tmpdir(), 'immich-video-'));
    try {
      const local = join(directory, basename(path));
      const started = performance.now();
      const source = await open(path, 'r');
      try {
        const target = await open(local, 'wx', 0o600);
        try {
          await copyVideo(source, target, original.size);
          await target.utimes(original.atime, original.mtime);
        } finally {
          await target.close();
        }
      } finally {
        await source.close();
      }
      const checkSource = async () => {
        const current = await stat(path);
        if (original.ino !== current.ino || original.size !== current.size || original.mtimeMs !== current.mtimeMs) {
          throw new Error('External video changed while extracting metadata');
        }
      };
      await checkSource();
      const rate = original.size / mib / ((performance.now() - started) / 1000);
      console.info(`Staged external video: ${Math.round(original.size / mib)} MiB at ${rate.toFixed(1)} MiB/s`);
      const result = await processFile(local);
      await checkSource();
      return result;
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  } finally {
    resolve();
  }
}
