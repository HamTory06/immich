# Blood vs Rust on the Immich Mac mini

The experiment used isolated Linux ARM64 containers on an M4. The NAS mounts were read-only. No production flags, queues, assets or databases were changed. [Raw samples](samples.jsonl) contain elapsed milliseconds and counts. The comparison baseline is the deployed fork at 9aa41c7, which already uses Blood to locate the ARW preview.

| Operation | Rust median (ms) | Blood median (ms) | Paired runs |
|---|---:|---:|---:|
| Dimensions of 80 in-memory JPEGs | 10.187 | 0.100 | 24 |
| Image generation per ARW | 335.675 | 335.885 | 96 |
| Local checksum, 37 files serial | 49.620 | 46.400 | 64 |
| Local checksum, 37 files in four lanes | 16.375 | 15.770 | 64 |
| NAS checksum, 32 previews serial | 17.085 | 17.145 | 32 |
| NAS checksum, 32 previews in four lanes | 5.655 | 5.545 | 32 |
| NAS checksum, 12 originals serial | 75.310 | 84.325 | 32 |
| NAS checksum, 12 originals in four lanes | 16.150 | 15.295 | 32 |

## Decision

Keep the current deployment. Reading dimensions saved about 0.126 ms per JPEG. The entire thumbnail, preview and thumbhash step took 33.088 seconds in Rust and 33.149 seconds using the Blood dimension reader across 96 pairs. The timing includes temporary output writes. It excludes queue and database activity. Fast dimension parsing only covers baseline or progressive 8-bit JPEGs within a bounded header, with Rust fallback. RAW sensor dimensions stay on the original path.

Native Blood workers won the local sequential checksums, but the NAS results varied. Blood won just 16 of 32 preview batches at either concurrency. On larger files the four-lane median improved by 5.3% while the serial median regressed by 12%. A worker pool is not justified for the current workload. These are warm-cache measurements, not sustained disk transfer rates.

## Reproduce

Use a disposable server container built from this branch with the experimental WASM module mounted at /usr/src/app/server/arw.wasm and the original Rust checksum addon installed. Set IMMICH_ARW_PREVIEW=true and IMMICH_BLOOD_ARW=true. Run node in /usr/src/app/server. Use only trusted test inputs. Do not publish source paths.

- Build the WASM module with `mise //blood-arw:build`. Feed compare-dimensions.mjs to `node --input-type=module -e` with stdin containing a JSON object. Its images field is an array of JPEG paths, and raw is an array of objects containing path and orientation. Repeat with REVERSE=1. The sample used 32 NAS previews and 48 embedded Sony JPEGs. Both passes checked dimensions and output bytes. Each timed pair switches only IMMICH_BLOOD_JPEG in the test process.
- Build the native benchmark with `mise //blood-arw:build-checksum-benchmark`. Mount dist/hashbench read-only at /bench/hashbench. Run hash-bench/compare.mjs in the same manner with stdin containing a JSON array of paths. Run twice at each CONCURRENCY of 1 and 4. The default pipe mode keeps one process per lane, excluding startup, and compares SHA-1 with an independent Node reference. Each round alternates execution order. The 37 generated files include empty, single-byte, 256 KiB boundary and 4 MiB inputs.
- In the samples, bench is the dimensions and image comparison, pipe and four use 32 previews, one and many use 12 larger JPEGs. The latter four series include the local control. A missing concurrency field means one lane.
