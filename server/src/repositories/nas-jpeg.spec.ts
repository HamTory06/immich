import { randomBytes } from 'node:crypto';
import { readNasJpeg } from 'src/repositories/nas-jpeg.js';

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('node:fs/promises', () => ({ open }));

const path = '/external/library/test.JPG';
const input = randomBytes(4 * 1024 * 1024 + 1);
input.writeUInt16BE(0xffd8);

function mockJpeg(size = input.length) {
  const file = {
    stat: vi.fn().mockResolvedValue({ isFile: () => true, size, mtimeMs: 1 }),
    close: vi.fn(),
    read: vi.fn(async (out: Buffer, start: number, length: number, position: number) => ({
      bytesRead: input.copy(out, start, position, position + length),
    })),
  };
  open.mockResolvedValue(file);
  return file;
}

describe('readNasJpeg', () => {
  beforeEach(() => {
    vi.stubEnv('IMMICH_NAS_JPEG_PREFETCH', 'true');
    open.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reads all three parts without gaps or overlaps', async () => {
    const file = mockJpeg();
    expect((await readNasJpeg(path))?.equals(input)).toBe(true);
    expect(file.read).toHaveBeenCalledTimes(3);
    expect(file.close).toHaveBeenCalledTimes(1);
  });

  it('leaves local files, non-JPEGs and disabled reads to the decoder', async () => {
    expect(await readNasJpeg('/data/a.jpg')).toBeUndefined();
    expect(await readNasJpeg('/external/a.arw')).toBeUndefined();
    vi.stubEnv('IMMICH_NAS_JPEG_PREFETCH', 'false');
    expect(await readNasJpeg(path)).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('falls back outside the memory limits and on short or failed reads', async () => {
    for (const size of [4096, 33 * 1024 * 1024]) {
      const file = mockJpeg(size);
      expect(await readNasJpeg(path)).toBeUndefined();
      expect(file.read).not.toHaveBeenCalled();
      expect(file.close).toHaveBeenCalledOnce();
    }
    mockJpeg().read.mockResolvedValueOnce({ bytesRead: 0 });
    expect(await readNasJpeg(path)).toBeUndefined();
    mockJpeg().read.mockRejectedValueOnce(new Error('read failed'));
    expect(await readNasJpeg(path)).toBeUndefined();
  });

  it('refuses mixed data from a changing file and closes it', async () => {
    const file = mockJpeg();
    file.stat.mockResolvedValueOnce({ isFile: () => true, size: input.length, mtimeMs: 0 });
    await expect(readNasJpeg(path)).rejects.toThrow('changed');
    expect(file.close).toHaveBeenCalledOnce();
  });
});
