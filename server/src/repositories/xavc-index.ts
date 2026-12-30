import { open, type FileHandle } from 'node:fs/promises';
import type { VideoPacketInfo } from 'src/types.js';

function check(condition: boolean): asserts condition {
  if (!condition) {
    throw new Error('Unsupported XAVC index');
  }
}

function boxes(data: Buffer) {
  const result = new Map<string, Buffer>();
  for (let offset = 0; offset < data.length;) {
    const size = data.readUInt32BE(offset);
    const name = data.toString('latin1', offset + 4, offset + 8);
    check(size >= 8 && offset + size <= data.length);
    if (!result.has(name)) {
      result.set(name, data.subarray(offset + 8, offset + size));
    } else {
      check(name === 'trak' || name === 'free' || name === 'uuid');
    }
    offset += size;
  }
  return (name: string) => {
    const box = result.get(name);
    if (!box) {
      throw new Error('Missing XAVC box');
    }
    return box;
  };
}

async function read(file: FileHandle, offset: number, length: number) {
  const data = Buffer.alloc(length);
  const { bytesRead } = await file.read(data, 0, length, offset);
  check(bytesRead === length);
  return data;
}

export function parseXavcIndex(moov: Buffer, payloadSize: number): VideoPacketInfo {
  const movie = boxes(moov);
  const track = boxes(movie('trak'));
  const media = boxes(track('mdia'));
  const table = boxes(boxes(media('minf'))('stbl'));
  const timing = table('stts');
  const edit = boxes(track('edts'))('elst');
  const samples = table('stsz');
  const description = table('stsd');
  const offsets = table('ctts');
  const sync = table('stss');
  const header = media('mdhd');
  const mvhd = movie('mvhd');
  check(media('hdlr').toString('latin1', 8, 12) === 'vide');
  check(description.readUInt32BE(4) === 1 && description.toString('latin1', 12, 16) === 'hvc1');
  check(timing.length === 16 && timing.readUInt32BE(0) === 0 && timing.readUInt32BE(4) === 1);
  const count = timing.readUInt32BE(8);
  const duration = timing.readUInt32BE(12);
  const totalDuration = count * duration;
  check(count > 0 && count <= 250_000 && duration > 0 && totalDuration <= 0xffff_ffff);
  check(header[0] === 0 && mvhd[0] === 0 && header.readUInt32BE(12) === mvhd.readUInt32BE(12));
  check(header.readUInt32BE(16) === totalDuration && mvhd.readUInt32BE(16) === totalDuration);
  check(edit.length === 20 && edit.readUInt32BE(0) === 0 && edit.readUInt32BE(4) === 1);
  check(edit.readUInt32BE(8) === totalDuration && edit.readUInt32BE(16) === 65536);
  const start = edit.readInt32BE(12);
  check(start >= 0 && start % duration === 0);
  check(samples.readUInt32BE(4) === 0 && samples.readUInt32BE(8) === count && samples.length === 12 + 4 * count);
  check(offsets.readUInt32BE(0) === 0 && offsets.length === 8 + 8 * offsets.readUInt32BE(4));
  const pts = new Float64Array(count);
  const seen = new Uint8Array(count);
  let index = 0;
  let bytes = 0;
  for (let pos = 8; pos < offsets.length; pos += 8) {
    const run = offsets.readUInt32BE(pos);
    const shift = offsets.readUInt32BE(pos + 4) - start;
    check(run > 0 && index + run <= count && shift % duration === 0);
    for (let n = 0; n < run; n++, index++) {
      const slot = index + shift / duration;
      check(slot >= 0 && slot < count && !seen[slot]);
      seen[slot] = 1;
      pts[index] = slot * duration;
      const size = samples.readUInt32BE(12 + 4 * index);
      check(size > 0);
      bytes += size;
    }
  }
  check(index === count && bytes <= payloadSize);
  check(sync.readUInt32BE(0) === 0 && sync.length === 8 + 4 * sync.readUInt32BE(4) && sync.readUInt32BE(8) === 1);
  const keyframePts: number[] = [];
  const keyframeAccDuration: number[] = [];
  const keyframeOwnDuration: number[] = [];
  let previous = 0;
  for (let pos = 8; pos < sync.length; pos += 4) {
    const frame = sync.readUInt32BE(pos);
    check(frame > previous && frame <= count);
    keyframePts.push(pts[frame - 1]);
    keyframeAccDuration.push(frame * duration);
    keyframeOwnDuration.push(duration);
    previous = frame;
  }
  return {
    totalDuration,
    packetCount: count,
    outputFrames: count,
    keyframePts,
    keyframeAccDuration,
    keyframeOwnDuration,
  };
}

export async function readXavcIndex(path: string): Promise<VideoPacketInfo | undefined> {
  try {
    const file = await open(path, 'r');
    try {
      const before = await file.stat();
      check(before.isFile());
      const head = await read(file, 0, 32);
      check(head.readUInt32BE(0) === 32 && head.toString('latin1', 4, 12) === 'ftypXAVC');
      let offset = head.readUInt32BE(0);
      let payloadSize = 0;
      for (let i = 0; i < 6; i++) {
        const box = await read(file, offset, 16);
        const name = box.toString('latin1', 4, 8);
        const extended = box.readUInt32BE(0) === 1;
        const size = extended ? Number(box.readBigUInt64BE(8)) : box.readUInt32BE(0);
        const header = extended ? 16 : 8;
        check(size >= header && offset + size <= before.size);
        if (name === 'moov') {
          check(payloadSize > 0 && size <= 8 * 1024 * 1024);
          const result = parseXavcIndex(await read(file, offset + header, size - header), payloadSize);
          const after = await file.stat();
          check(before.size === after.size && before.mtimeMs === after.mtimeMs);
          return result;
        }
        check(name === 'uuid' || name === 'free' || (name === 'mdat' && !payloadSize));
        if (name === 'mdat') {
          payloadSize = size - header;
        }
        offset += size;
      }
    } finally {
      await file.close();
    }
  } catch {
    return;
  }
}
