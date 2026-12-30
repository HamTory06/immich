import { MediaRepository } from './dist/repositories/media.repository.js';
import { MediaService } from './dist/services/media.service.js';
import { jpegDimensions, readArwPreview } from './dist/repositories/blood-arw.js';
import { defaults } from './dist/dtos/config.dto.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const { images, raw } = JSON.parse(fs.readFileSync(0));
const logger = { setContext() {}, debug() {}, warn() {} };
const repo = new MediaRepository(logger);
const svc = Object.create(MediaService.prototype);
Object.defineProperties(svc, {
  mediaRepository: { value: repo },
  logger: { value: logger },
  storageCore: { value: { ensureFolders() {} } },
});
const directory = fs.mkdtempSync('/tmp/dim-check-');
svc.getImageFile = (_, o) => ({ ...o, path: directory + '/' + o.fileType + '.' + o.format });
const modes = process.env.REVERSE === '1' ? ['blood', 'rust'] : ['rust', 'blood'];
const select = (mode) => {
  process.env.IMMICH_BLOOD_JPEG = String(mode === 'blood');
};
const input = [];
try {
  select('blood');
  for (const path of images) input.push(fs.readFileSync(path));
  for (const { path } of raw) {
    const jpeg = await readArwPreview(path);
    assert(jpeg);
    input.push(jpeg);
  }
  const expected = [];
  for (const buf of input) {
    const dimensions = await repo.getImageMetadata(buf);
    assert.deepEqual(jpegDimensions(buf), dimensions);
    expected.push(Math.min(dimensions.width, dimensions.height));
  }
  for (const size of [0, 1, 4, 4097, 131073]) {
    const invalid = Buffer.alloc(size, 0xff);
    if (size >= 2) invalid[1] = 0xd8;
    assert.equal(jpegDimensions(invalid), undefined);
  }
  console.log(JSON.stringify({ matched: expected.length, previews: images.length, embedded: raw.length }));
  for (let round = -2; round < 12; round++) {
    for (const mode of modes) {
      select(mode);
      const result = [];
      const start = performance.now();
      for (const buf of input) result.push(await svc.getImageSize(buf));
      const ms = performance.now() - start;
      assert.deepEqual(result, expected);
      if (round >= 0) console.log(JSON.stringify({ round, mode, ms: +ms.toFixed(3) }));
    }
    modes.reverse();
  }
  for (const [i, { path, orientation }] of raw.entries()) {
    const asset = { originalPath: path, originalFileName: path.split('/').pop(), exifInfo: { orientation }, edits: [] };
    await readArwPreview(path);
    let previous;
    for (const mode of modes) {
      select(mode);
      const start = performance.now();
      const output = await svc.generateImageThumbnails(asset, defaults);
      const ms = performance.now() - start;
      const data = [output.thumbhash, ...output.files.map((item) => fs.readFileSync(item.path))];
      if (previous) assert(data.every((v, j) => Buffer.from(v).equals(previous[j])));
      previous = data;
      console.log(JSON.stringify({ i, mode, ms: +ms.toFixed(2) }));
    }
    modes.reverse();
  }
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}
