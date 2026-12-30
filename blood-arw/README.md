# Blood ARW preview reader

Opt-in helper for the Sony RAW preview path in this fork. Blood 0.0.28 compiles to a WebAssembly library with no imports. Each call gets a fresh instance and at most 256 KiB of TIFF header data. The Node repository handles file access. It checks the range, a 16 MiB limit, JPEG delimiters and file stability. Immich checks the preview dimensions and retains its ExifTool fallback.

Only little-endian Sony files with the supported three-directory layout and a larger third JPEG qualify. The service keeps the existing RAW preview eligibility rules. Other formats, full RAW development and video metadata are unchanged. A malformed preview can still fail decoding, in which case the existing ARW preference path can retry from the original.

## Build and enable

Build from the repository root with Docker and mise.

```sh
mise //blood-arw:build
```

The standalone build checks the pinned compiler download, runs Blood checks, tests and lint offline, and emits `blood-arw/dist/arw.wasm`. With a server built from this fork, add these entries to the existing service, preserving its other settings. Adjust the host path relative to the Compose project.

```yaml
services:
  immich-server:
    environment:
      IMMICH_ARW_PREVIEW: "true"
      IMMICH_BLOOD_ARW: "true"
    volumes:
      - ./blood-arw/dist/arw.wasm:/usr/src/app/server/arw.wasm:ro
```

Alternatively bake the file into that same server path. Recreate the server after draining active jobs. Set `IMMICH_BLOOD_ARW=false` and recreate to return to ExifTool for embedded preview extraction. The other image settings do not need to change.

## Compare

Run from the project root. Supply a private JSON array of objects with `path` and `orientation` for ARW files already readable inside the container. The harness runs in its own Node process without changing the main worker environment. It writes generated images to temporary storage and compares bytes before cleanup.

```sh
docker exec -i -w /usr/src/app/server -e IMMICH_ARW_PREVIEW=true immich_server node --input-type=module -e "$(cat blood-arw/benchmark.mjs)" < /path/to/private-input.json
```

On a Mac mini M4 running Linux ARM64 containers with NAS storage, the final reader hit 48 of 48 files. The extraction run alternated which implementation went first across pairs. The second run repeated extraction then measured thumbnail, preview and thumbhash generation on the warmed inputs. These measurements exclude queueing, the database and final network writes. Filesystem caches were not flushed. Results depend on the camera, input size, cache state and NAS load.

| Median elapsed time | ExifTool | Blood |
|---|---:|---:|
| Extract embedded JPEG, first pass with mixed cache state | 538 ms | 353 ms |
| Extract embedded JPEG, repeat pass | 219.5 ms | 21.5 ms |
| Generate both images and thumbhash, warmed | 511 ms | 337 ms |

[First pass](extraction.jsonl) and [repeat pass](pipeline.jsonl) contain timings in milliseconds and sample indices. The first pass includes extra paired renders on four files. The repeat pass compares all 48. No file names or media are included.
