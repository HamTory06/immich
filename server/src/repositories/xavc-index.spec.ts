import { parseXavcIndex, readXavcIndex } from 'src/repositories/xavc-index.js';

function words(...values: number[]) {
  const result = Buffer.alloc(values.length * 4);
  for (const [index, value] of values.entries()) {
    result.writeUInt32BE(value, index * 4);
  }
  return result;
}

function box(tag: string, ...parts: Buffer[]) {
  const data = Buffer.concat(parts);
  return Buffer.concat([words(data.length + 8), Buffer.from(tag), data]);
}

function fixture(shifts = [2, 0, 1], key = 3) {
  const header = words(0, 0, 0, 60_000, 3003);
  const table = box(
    'stbl',
    box('stsd', words(0, 1, 8), Buffer.from('hvc1')),
    box('stts', words(0, 1, 3, 1001)),
    box('stsz', words(0, 0, 3, 20, 30, 40)),
    box('ctts', words(0, shifts.length, ...shifts.flatMap((shift) => [1, shift * 1001]))),
    box('stss', words(0, 2, 1, key)),
  );
  const media = box('mdia', box('mdhd', header), box('hdlr', words(0, 0), Buffer.from('vide')), box('minf', table));
  const edits = box('edts', box('elst', words(0, 1, 3003, 1001, 65536)));
  return Buffer.concat([box('mvhd', header), box('trak', edits, media)]);
}

describe('XAVC packet index', () => {
  it('applies composition offsets and edit time in decode order', () => {
    expect(parseXavcIndex(fixture(), 90)).toEqual({
      totalDuration: 3003,
      packetCount: 3,
      outputFrames: 3,
      keyframePts: [1001, 2002],
      keyframeAccDuration: [1001, 3003],
      keyframeOwnDuration: [1001, 1001],
    });
  });

  it('rejects missing or repeated presentation slots, invalid sync samples and short payloads', () => {
    expect(() => parseXavcIndex(fixture([2, 0]), 90)).toThrow();
    expect(() => parseXavcIndex(fixture([1, 0, 1]), 90)).toThrow();
    expect(() => parseXavcIndex(fixture(undefined, 4), 90)).toThrow();
    expect(() => parseXavcIndex(fixture(), 89)).toThrow();
    expect(() => parseXavcIndex(fixture().subarray(0, -1), 90)).toThrow();
  });

  it('falls back when the file cannot be opened', async () => {
    await expect(readXavcIndex('')).resolves.toBeUndefined();
  });
});
