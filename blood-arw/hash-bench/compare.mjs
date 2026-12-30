import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';

const rust = createRequire(import.meta.url)('./immich-checksum.node');
const run = promisify(execFile);
const strategy = process.env.STRATEGY ?? 'pipe';
const concurrency = Number(process.env.CONCURRENCY || 1);
assert([1, 4].includes(concurrency));
const workers = Array.from({ length: concurrency }, () => {
  if (strategy !== 'pipe') return {};
  const worker = spawn('/bench/hashbench', ['--pipe'], { stdio: ['pipe', 'pipe', 'inherit'] });
  return { worker, reader: worker.stdout[Symbol.asyncIterator]() };
});
async function blood(paths, { worker, reader }) {
  if (strategy === 'batch') return (await run('/bench/hashbench', paths, { encoding: 'buffer' })).stdout;
  const results = [];
  for (const path of paths) {
    if (worker) {
      worker.stdin.write(path + '\0');
      let digest = Buffer.alloc(0);
      while (digest.length < 20) {
        const part = await reader.next();
        assert(!part.done);
        digest = Buffer.concat([digest, part.value]);
      }
      assert.equal(digest.length, 20);
      results.push(digest);
    } else {
      results.push((await run('/bench/hashbench', [path], { encoding: 'buffer' })).stdout);
    }
  }
  return Buffer.concat(results);
}

async function compare(paths, label, rounds) {
  const expected = Buffer.concat(paths.map((path) => createHash('sha1').update(fs.readFileSync(path)).digest()));
  const lanes = workers.map((_, i) => paths.filter((path, j) => j % concurrency === i));
  const timings = { rust: [], blood: [] };
  for (let i = -2; i < rounds; i++) {
    for (const mode of i % 2 ? ['blood', 'rust'] : ['rust', 'blood']) {
      const start = performance.now();
      const outputs = await Promise.all(
        lanes.map(async (lane, i) => {
          if (mode === 'blood') return blood(lane, workers[i]);
          const values = [];
          for (const path of lane) values.push(await rust.hashFile(path));
          return Buffer.concat(values);
        }),
      );
      const elapsed = performance.now() - start;
      for (const [j] of paths.entries()) {
        const pos = Math.floor(j / concurrency) * 20;
        assert(outputs[j % concurrency].subarray(pos, pos + 20).equals(expected.subarray(j * 20, j * 20 + 20)));
      }
      if (i >= 0) timings[mode].push(+elapsed.toFixed(2));
    }
  }
  console.log(
    JSON.stringify({
      strategy,
      concurrency,
      label,
      count: paths.length,
      bytes: paths.reduce((s, p) => s + fs.statSync(p).size, 0),
      timings,
    }),
  );
}
const dir = fs.mkdtempSync('/tmp/blood-bench-');
try {
  const paths = [0, 1, 262143, 262144, 262145, ...Array(32).fill(4194304)].map((size, i) => {
    const file = dir + '/시험-' + i;
    fs.writeFileSync(file, randomBytes(size));
    return file;
  });
  await compare(paths, 'local', 16);
  const nas = JSON.parse(fs.readFileSync(0));
  if (nas.length) await compare(nas, 'nas', 16);
} finally {
  for (const { worker } of workers) worker?.stdin.end();
  fs.rmSync(dir, { force: true, recursive: true });
}
