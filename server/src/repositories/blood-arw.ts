import { readFileSync } from 'node:fs';
import { open } from 'node:fs/promises';

type ArwExports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors: () => void;
  blood_alloc: (length: number, alignment: number) => number;
  arw_preview: (pointer: number, length: number) => bigint;
};

const headerSize = 256 * 1024;
let compiled: WebAssembly.Module | undefined;

function locate(header: Buffer) {
  compiled ??= new WebAssembly.Module(readFileSync(new URL('../../arw.wasm', import.meta.url)));
  const api = new WebAssembly.Instance(compiled).exports as unknown as ArwExports;
  api.__wasm_call_ctors();
  const pointer = api.blood_alloc(header.length, 16);
  if (!pointer) {
    return;
  }
  new Uint8Array(api.memory.buffer, pointer, header.length).set(header);
  const range = api.arw_preview(pointer, header.length);
  if (range > 0n) {
    return { offset: Number(range >> 32n), length: Number(range & 0xffff_ffffn) };
  }
}

export async function readArwPreview(path: string): Promise<Buffer | undefined> {
  if (process.env.IMMICH_BLOOD_ARW !== 'true' || !/[.]arw$/i.test(path)) {
    return;
  }
  try {
    const file = await open(path, 'r');
    try {
      const before = await file.stat();
      if (!before.isFile() || before.size < headerSize) {
        return;
      }
      const header = Buffer.allocUnsafe(headerSize);
      const { bytesRead } = await file.read(header, 0, header.length, 0);
      const range = locate(header.subarray(0, bytesRead));
      if (!range || range.length < 4 || range.length > 16 * 1024 * 1024 || range.offset + range.length > before.size) {
        return;
      }
      const jpeg = Buffer.allocUnsafe(range.length);
      const width = Math.ceil(jpeg.length / 3);
      const reads = await Promise.allSettled(
        [0, width, 2 * width].map(async (start) => {
          const length = Math.min(width, jpeg.length - start);
          const { bytesRead } = await file.read(jpeg, start, length, range.offset + start);
          return bytesRead === length;
        }),
      );
      if (reads.some((part) => part.status === 'rejected' || !part.value)) {
        return;
      }
      if (jpeg.readUInt16BE(0) !== 0xffd8 || jpeg.readUInt16BE(jpeg.length - 2) !== 0xffd9) {
        return;
      }
      const after = await file.stat();
      if (before.size === after.size && before.mtimeMs === after.mtimeMs) {
        return jpeg;
      }
    } finally {
      await file.close();
    }
  } catch {
    return;
  }
}
