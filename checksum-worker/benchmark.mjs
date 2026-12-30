import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const source = '../server/src/repositories/file-checksum.ts';
process.env.IMMICH_RUST_CHECKSUM = 'false';
const { fileChecksum: original } = await import(source);
process.env.IMMICH_RUST_CHECKSUM = 'true';
const { fileChecksum: accelerated } = await import(source + '?rust');

function largeBuffer(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1');
    const stream = createReadStream(path, { highWaterMark: 256 * 1024 });
    stream.on('error', reject);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest()));
  });
}

async function integrity(path) {
  const hash = createHash('sha1');
  await pipeline([
    createReadStream(path),
    new Writable({
      write(chunk, _encoding, callback) {
        hash.update(chunk);
        callback();
      },
    }),
  ]);
  return hash.digest();
}

const methods = {
  integrity,
  original,
  largeBuffer,
  rust: (path) => accelerated(path, () => assert.fail('unexpected fallback')),
};

async function run(paths, concurrency, method) {
  const results = [];
  let index = 0;
  const start = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (index < paths.length) {
        const i = index++;
        results[i] = await method(paths[i]);
      }
    }),
  );
  return { ms: performance.now() - start, results };
}

async function compare(paths, concurrency) {
  const expected = (await run(paths, concurrency, original)).results;
  const names = Object.keys(methods);
  const samples = Object.fromEntries(names.map((name) => [name, []]));
  for (const name of names) {
    assert.deepEqual((await run(paths, concurrency, methods[name])).results, expected);
  }
  for (let round = 0; round < 8; round++) {
    for (const name of names) {
      const { ms, results } = await run(paths, concurrency, methods[name]);
      assert.deepEqual(results, expected);
      samples[name].push(Number(ms.toFixed(2)));
    }
    names.push(names.shift());
    if (round === 3) names.reverse();
  }
  const median = Object.fromEntries(
    names.map((name) => {
      const sorted = samples[name].toSorted((a, b) => a - b);
      return [name, (sorted[3] + sorted[4]) / 2];
    }),
  );
  console.log(JSON.stringify({ count: paths.length, concurrency, median, samples }));
}

const dir = await mkdtemp(join(tmpdir(), 'immich-check-'));
try {
  const empty = join(dir, '사진 🖼');
  await writeFile(empty, '');
  assert.deepEqual(await methods.rust(empty), createHash('sha1').digest());
  assert.deepEqual(await accelerated(Buffer.from(empty)), await original(empty));
  await assert.rejects(accelerated(join(dir, 'missing')), { code: 'ENOENT' });
  await assert.rejects(accelerated(dir), { code: 'EISDIR' });
  for (const size of [1, 262143, 262144, 262145]) {
    const data = randomBytes(size);
    await writeFile(empty, data);
    assert.deepEqual(await methods.rust(empty), createHash('sha1').update(data).digest());
  }
  const paths = [];
  for (let i = 0; i < 128; i++) {
    paths.push(join(dir, String(i)));
    await writeFile(paths[i], randomBytes(4 * 1024 * 1024));
  }
  const images = process.env.IMAGE_DIR;
  if (images) {
    const files = await readdir(images, { recursive: true, withFileTypes: true });
    const photos = files
      .filter((f) => f.isFile() && /\.(jpg|png|webp)$/i.test(f.name))
      .map((f) => join(f.parentPath, f.name))
      .sort();
    assert(photos.length > 0);
    for (const concurrency of [1, 4]) await compare(photos, concurrency);
  }
  for (const concurrency of [1, 4]) await compare(paths, concurrency);
} finally {
  await rm(dir, { recursive: true, force: true });
}
