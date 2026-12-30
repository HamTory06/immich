# Optional Rust file checksums

The Linux server image builds the Node-API module and places it in the server package root. Set `IMMICH_RUST_CHECKSUM=true` on the rebuilt server and restart it to opt in. Unset the flag and restart to restore the Node implementation. A missing or incompatible module with the flag enabled fails startup.

The worker computes the same SHA-1 bytes as CryptoRepository.hashFile and the integrity checksum jobs. The algorithm stays fixed for compatibility. Each asynchronous task reads one file in 256 KiB blocks on the shared libuv pool. Long reads can delay unrelated work on the pool, particularly on network storage. Buffer paths and malformed UTF-16 stay on Node. Native read errors retry on Node to preserve filesystem error codes. A failed report refresh retains its report on non-ENOENT read errors instead of comparing a partial digest.

External library traversal already uses walkrs. Path-based import checksums, streaming upload ingestion, duplicate decisions, EXIF, thumbnails and video processing are unchanged.

## Reproduce on Linux

Run from the repository root with mise, Rust and Node 26. Stop any development server using this checkout before swapping builds. The benchmark writes a temporary 512 MiB corpus locally and reads optional images without changing them.

```sh
mise //checksum-worker:check
images=$(mktemp -d)
git archive 9fb8ce76f51f86d7d84e876dc7628e8fc3f00278 '*.png' '*.webp' | tar -x -C "$images"
IMAGE_DIR="$images" mise //checksum-worker:bench
```

The harness tests empty and Unicode paths, Buffer paths, missing files, directories and block boundaries. Every timed digest is compared to the original stream result outside the timer. A native fallback on valid files fails the run. The integrity baseline reproduces the original pipeline with createReadStream. The original column uses the extracted CryptoRepository stream implementation. The 256 KiB Node column changes only the stream block size.

## Measurements

Linux x86-64 on Docker Desktop, Ryzen 9 9950X3D, Node 26.15.1, Rust 1.101.0 release. Each cell is median elapsed milliseconds over eight runs after warmup, with execution order rotated and reversed. See [samples](samples.jsonl) for all measurements. Images comprise 159 PNG and 148 WebP files (60,529,457 bytes). Generated files contain independent random bytes.


| Files | In flight | Original | Integrity | Node 256 KiB | Rust | Original / Rust |
|---|---:|---:|---:|---:|---:|---:|
| 307 images | 1 | 163.66 | 201.325 | 124.475 | 53.545 | 3.06 x |
| 307 images | 4 | 91.54 | 109.33 | 78.915 | 16.885 | 5.42 x |
| 128 x 4 MiB | 1 | 827.11 | 874.87 | 404.53 | 224.12 | 3.69 x |
| 128 x 4 MiB | 4 | 428.265 | 458.45 | 276.205 | 56.775 | 7.54 x |

These are warm local page-cache measurements of file checksums only. They exclude database, queue and network costs. Concurrency four models independent calls. The main integrity job still checks one file at a time. No production or NAS speedup is inferred.
