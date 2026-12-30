import { MediaService } from './dist/services/media.service.js';
import { MediaRepository } from './dist/repositories/media.repository.js';
import { defaults } from './dist/dtos/config.dto.js';
import { exiftool } from 'exiftool-vendored';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const log = { setContext() {}, debug() {}, warn() {} };
const repo = new MediaRepository(log),
  svc = Object.create(MediaService.prototype);
Object.defineProperties(svc, {
  mediaRepository: { value: repo },
  logger: { value: log },
  storageCore: { value: { ensureFolders() {} } },
});
const dir = fs.mkdtempSync('/tmp/bench-arw-');
svc.getImageFile = (a, o) => ({ ...o, path: dir + '/' + o.fileType + '.' + o.format });
let calls = 0;
const original = repo.getEmbeddedImages.bind(repo);
repo.getEmbeddedImages = (...args) => {
  calls++;
  return original(...args);
};
const paths = JSON.parse(fs.readFileSync(0));
try {
  for (const [i, { path, orientation }] of paths.entries()) {
    const outputs = [],
      row = { i };
    for (const mode of [1, 2].includes(i % 4) ? ['stock', 'blood'] : ['blood', 'stock']) {
      process.env.IMMICH_BLOOD_ARW = String(mode === 'blood');
      const prev = calls;
      const t = performance.now();
      const result = await svc.extractImage(path, 1440);
      row[mode] = Math.round(performance.now() - t);
      if (mode === 'blood') row.hit = calls === prev;
      outputs.push(result?.buffer);
    }
    assert(outputs[0]?.equals(outputs[1]) || (!outputs[0] && !outputs[1]), 'embedded JPEG mismatch');
    row.bytes = outputs[0]?.length;
    console.log(JSON.stringify(row));
    if (row.hit) {
      let previous;
      for (const mode of i % 2 ? ['stock', 'blood'] : ['blood', 'stock']) {
        process.env.IMMICH_BLOOD_ARW = String(mode === 'blood');
        const asset = {
          originalPath: path,
          originalFileName: path.split('/').pop(),
          exifInfo: { orientation },
          edits: [],
        };
        const t = performance.now();
        const r = await svc.generateImageThumbnails(asset, defaults);
        const ms = Math.round(performance.now() - t);
        const data = [r.thumbhash, ...r.files.map((f) => fs.readFileSync(f.path))];
        if (previous)
          assert(
            data.every((v, j) => Buffer.from(v).equals(previous[j])),
            'thumbnail mismatch',
          );
        previous = data;
        console.log(JSON.stringify({ i, mode, ms }));
      }
    }
  }
} finally {
  await exiftool.end();
  fs.rmSync(dir, { recursive: true, force: true });
}
