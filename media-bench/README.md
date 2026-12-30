# NAS JPEG reads and libvips concurrency

The Mac mini M4 deployment uses a Linux ARM64 container with 10 logical CPUs and an NFS-backed external library. We tested the 4.0.1 deployment and a replacement built from its native source with the libvips threading option. Other settings, including Blood ARW extraction, stayed the same.

## Controls

- `IMMICH_NAS_JPEG_PREFETCH=true` reads external JPEGs from 4 through 32 MiB in three disjoint ranges when a target size is requested. The prefetch stage reserves up to 96 MiB for reads in progress per process. Decoded bitmaps and buffers already passed to the decoder consume additional memory. Short reads, non-JPEG headers and out-of-range files use the normal path. A file change observed during the read aborts that decode.
- `IMMICH_VIPS_THREADS=4` sets libvips concurrency at native initialization. Valid values are 1 through 4. The default is 1. This setting applies to the entire libvips process.
- To disable, unset both options and recreate the server after active jobs finish. Rebuild the native addon for the concurrency setting to take effect.

## Method and results

Each batch has three concurrent photos. A SHA-256 digest covers the thumbhash and the bytes of both generated files. All compared results matched. The timings include output readback for verification. The tests use temporary output folders. They do not include queue wait, database work or downstream ML. Activity on the shared volume continued during testing. OS caches were not flushed.

| Experiment | Default | Candidate |
|---|---:|---:|
| Initial 24 JPEGs, first-read batch median | 11.576 s | 6.782 s |
| Second 36 JPEGs, first-read batch median | 6.788 s | 4.864 s |
| Local JPEG decode, per-image median | 448 ms | 354 ms |
| Local ARW embedded JPEG decode, per-image median | 308 ms | 253 ms |
| NAS JPEG, 18 photos with NAS output, total | 55.027 s | 43.848 s |
| NAS ARW, 18 photos with NAS output, first comparison | 32.295 s | 37.520 s |
| NAS ARW, same photos, reversed comparison | 36.638 s | 26.640 s |

The first two trials alternate which reader gets the first access. Each first-read column covers half of the images. The second trial used the production helper. The local decode test copied six JPEG and six ARW files to temporary storage and rotated 1, 2, 4 and 3 threads over three iterations per setting. ARW decode timing starts after extraction. The combined trial used the deployed UV thread pool size of 10, split alternating batches across two groups, and swapped groups for the second pass. The full 36-photo total dropped from 87.322 s to 81.368 s. The median batch time rose from 5.806 s to 6.476 s in that trial. The RAW repeat demonstrates high NAS write variance. The two RAW trials together used 68.933 s and 64.160 s. No NAS configuration or write durability was changed.

## Repeating the combined trial

In each test container run `node --input-type=module -e "$(cat compare.mjs)"` from /usr/src/app/server with a private JSON array on stdin. Each entry has an absolute container path and the original orientation. Set OUTPUT_ROOT to a dedicated writable scratch mount, with the sources mounted read-only. Use a separate process for each set of options, switch the order of batches between runs and compare hashes locally. The runner prints hashes intended only for local verification.

[Timings](timings.jsonl) and [reversed RAW run](repeat.jsonl) contain elapsed milliseconds without file names, identifiers or hashes. The decode arrays list completion order. The path and read labels mean baseline and candidate. The initial trial separated the read step from the decoder, while the combined trial includes JPEG prefetch in the decode interval.
