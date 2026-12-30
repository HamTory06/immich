import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { MediaRepository } from './dist/repositories/media.repository.js';
import { MediaService } from './dist/services/media.service.js';
import { defaults } from './dist/dtos/config.dto.js';
const repo = new MediaRepository({ setContext() {}, warn() {}, debug() {} }),
  svc = Object.create(MediaService.prototype);
Object.defineProperties(svc, {
  mediaRepository: { value: repo },
  storageCore: { value: { ensureFolders() {} } },
  logger: { value: { warn() {}, debug() {} } },
});
const src = JSON.parse(fs.readFileSync(0));
const dir = fs.mkdtempSync((process.env.OUTPUT_ROOT || '/tmp') + '/.immich-test-');
svc.getImageFile = (a, o) => ({ ...o, path: dir + '/' + i + '-' + a.id + '-' + o.fileType + '.' + o.format });
const original = repo.decodeImage.bind(repo);
let decode = [];
repo.decodeImage = async (p, o) => {
  const d = performance.now(),
    res = await original(p, o);
  decode.push(Math.round(performance.now() - d));
  return res;
};
const lanes = 3;
let i = 0;
try {
  for (i = 0; i < src.length; i += lanes) {
    const inputs = src.slice(i, i + lanes);
    const mode = process.env.MODE ?? 'default';
    decode = [];
    const t = performance.now();
    const data = await Promise.all(
      inputs.map(async ({ path, orientation }, id) => {
        const r = await svc.generateImageThumbnails(
          { id, originalPath: path, originalFileName: path.split('/').pop(), exifInfo: { orientation }, edits: [] },
          defaults,
        );
        const digest = createHash('sha256').update(r.thumbhash);
        for (const file of r.files) digest.update(fs.readFileSync(file.path));
        return digest.digest('hex');
      }),
    );
    console.log(JSON.stringify({ i, mode, ms: Math.round(performance.now() - t), decode, data }));
  }
} finally {
  fs.rmSync(dir, { force: true, recursive: true });
}
