import { createHash } from 'node:crypto';
import { access, mkdtemp, open, rm, stat, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withVideoStage } from 'src/repositories/video-stage.js';

const state = vi.hoisted(() => ({ source: '', available: 0 }));
const path = '/external/test/카메라.MP4';

vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...fs,
    statfs: async () => ({ bavail: state.available, bsize: 1024 * 1024 }),
    stat: (p: string) => fs.stat(p === path ? state.source : p),
    open: (p: string, flags: string, mode?: number) => fs.open(p === path ? state.source : p, flags, mode),
  };
});

describe('external video staging', () => {
  let directory: string;
  beforeEach(async () => {
    vi.stubEnv('IMMICH_STAGE_NAS_VIDEO', 'true');
    directory = await mkdtemp(join(tmpdir(), 'stage-test-'));
    state.source = join(directory, 'input.mp4');
    state.available = 32 * 1024;
    await writeFile(state.source, 'test');
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  it('bypasses small inputs, disabled staging and low disk space', async () => {
    const identity = async (input: string) => input;
    expect(await withVideoStage(path, identity)).toBe(path);
    await truncate(state.source, 128 * 1024 * 1024);
    state.available = 12 * 1024;
    expect(await withVideoStage(path, identity)).toBe(path);
    state.available = 32 * 1024;
    vi.stubEnv('IMMICH_STAGE_NAS_VIDEO', 'false');
    expect(await withVideoStage(path, identity)).toBe(path);
  });

  it('preserves content across chunk boundaries and removes the copy after a probe error', async () => {
    const file = await open(state.source, 'r+');
    try {
      await file.write(Buffer.from('end'), 0, 3, 128 * 1024 * 1024 - 1);
    } finally {
      await file.close();
    }
    const digest = async (input: string) => {
      const stream = (await open(input)).createReadStream();
      const hash = createHash('sha256');
      for await (const data of stream) {
        hash.update(data);
      }
      return hash.digest('hex');
    };
    let staged = '';
    await expect(
      withVideoStage(path, async (input) => {
        staged = input;
        expect(input).not.toBe(path);
        expect((await stat(input)).mode & 0o777).toBe(0o600);
        expect(await digest(input)).toEqual(await digest(state.source));
        throw new Error('probe failed');
      }),
    ).rejects.toThrow('probe failed');
    await expect(access(staged)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
