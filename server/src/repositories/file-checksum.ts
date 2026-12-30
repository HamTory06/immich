import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createRequire } from 'node:module';

type Worker = { hashFile(path: string): Promise<Buffer> };

const worker: Worker | undefined =
  process.env.IMMICH_RUST_CHECKSUM === 'true'
    ? createRequire(import.meta.url)('../../immich-checksum.node')
    : undefined;

export function streamChecksum(filepath: string | Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const hash = createHash('sha1');
    const stream = createReadStream(filepath);
    stream.on('error', (error) => reject(error));
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest()));
  });
}

export async function fileChecksum(filepath: string | Buffer, fallback = streamChecksum): Promise<Buffer> {
  if (worker && typeof filepath === 'string' && filepath.isWellFormed()) {
    try {
      return await worker.hashFile(filepath);
    } catch {
      return fallback(filepath);
    }
  }

  return fallback(filepath);
}
