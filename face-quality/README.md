# Portrait selection for external libraries

This optional batch tool is for a Docker Compose installation with the standard Immich containers, the video and machine learning services from this fork, a named /data volume and a cached buffalo_l v2 ONNX detector. Run on the Docker host with bash, Python 3 and an explicit owner UUID. Keep the working directory on a private local filesystem outside the checkout. A database backup is recommended before applying changes.

```sh
bash face-quality/run.sh "$OWNER_ID"
APPLY=1 bash face-quality/run.sh "$OWNER_ID"
```

A dry run keeps the crops, scores and WebP candidates under ~/.immich-portraits for review. Set IMMICH_PORTRAIT_STATE to change that location. Apply mode runs a fresh selection, records changed rows in applied-changes.jsonl and removes temporary crops and candidates. Keep the journal private. If an unclean shutdown leaves a processing directory, verify that no run is active before clearing that lock.

The query considers untouched, unnamed people with no portrait, birthday, favorite or hidden flag and at least three visible eligible faces. Source previews must belong to the same owner and group, with no edits, offline flag or deletion. The shortlist contains up to three candidates and the current face if eligible. The detector checks crop centering and landmark symmetry. Sharpness, brightness, size and eye visibility influence the score. Eye detection is a heuristic and does not classify closed eyes or masks reliably. The crop scoring threshold is separate from the server's detection threshold for new photos.

Changing the representative requires a single group occurrence in the photo, cosine distance at most 0.4 to the previous face, a minimum face size and a quality margin. If no change qualifies, the existing eligible face can still get a thumbnail. Unresolved groups stay untouched. This tool does not reassign faces or re-cluster the library.

The publisher uses an exclusive file create and checks the previous face and update ID before writing the person row. To reverse a batch, consult its journal and restore the previous face only for rows whose current owner, group, version, face and thumbnail still match that journal. A later user edit takes precedence. The publisher never overwrites an existing thumbnail. Normal Immich thumbnail jobs can later regenerate the image from the selected face.

## Conservative automatic recognition

Set `IMMICH_FACE_CONSENSUS=true` on the server to enable the stricter matcher. The default remains off. Manual assignments and existing group membership are outside this code path.

The matcher counts distinct assets toward the configured minimum. It checks up to twelve neighbors beyond the target at the default settings and filters out offline assets, deleted faces and invisible faces. Existing cluster, birth-date and deletion constraints still apply. The nearest candidate must beat the nearest competing group by 0.02. Beyond cosine distance 0.35 it also needs a second asset supporting that group ahead of the rival. The configured distance limit still caps the search. Ambiguous matches are left unassigned. The same-asset guard remains in place.

### Read-only evaluation

The test hid the group of each target, reused the deployed search and recognition methods with writes replaced by an in-memory recorder, and kept PostgreSQL read-only. The comparison used 32 VectorChord probes, buffalo_l, minimum 5 and maximum distance 0.4. The sample included visible, assigned machine-learning faces in groups with at least five faces. Up to two faces per unnamed group and 100 per named group were sampled by a stable hash. The 2,810 targets in the comparison were separate from the 2,845 used to select thresholds. Groups themselves were not held out. The reference labels are existing Immich groups and may contain mistakes.

| Prediction on the held-out faces | Original | Conservative |
|---|---:|---:|
| Same existing group | 2,235 | 2,086 |
| Different existing group | 50 | 23 |
| No existing group selected | 525 | 701 |

Agreement among predictions rose from 97.81% to 98.91%. Coverage fell from 81.32% to 75.05%. This is an internal consistency check. It cannot establish true recognition accuracy without independently labeled data.

Run `replay.mjs` with `node --input-type=module -e` in a separate test process from the built server directory. Supply a private JSON array on stdin containing the target face ID in `id` and its current group ID in `g`. The replay exits if a group has changed. Keep IDs, embeddings, crops and credentials out of version control.

## Strict recognition

Set `IMMICH_FACE_STRICT=true` to enable the strict rules, which also activate consensus candidate filtering. Turn this flag off while retaining `IMMICH_FACE_CONSENSUS=true` to restore conservative matching. Both flags are read by the server process.

Any second assigned group among the eligible neighbors vetoes automatic assignment. With a single candidate group, require a distance at most 0.20 or support at distance at most 0.30 from at least two other assets. The configured maximum distance still applies. Ambiguous results stay unassigned, and no new group is created for those conflicts. A face with no assigned neighbors still uses the normal new-group logic. Existing group assignments are untouched.

The current replay compares conservative and strict recognition with writes disabled. The first set informed the stricter rules. The second set used 6,000 different faces sampled from the remaining eligible rows, with no target overlap. People and reference photos may still overlap.

| Sample | Mode | Same group | Different group | No existing group selected |
|---|---|---:|---:|---:|
| Original 2,810 | Conservative | 2,086 | 23 | 701 |
| Original 2,810 | Strict | 1,388 | 0 | 1,422 |
| Additional 6,000 | Conservative | 4,541 | 28 | 1,431 |
| Additional 6,000 | Strict | 2,759 | 0 | 3,241 |

The strict policy trades coverage for fewer conflicting assignments. The zero observed disagreements are specific to these samples and do not guarantee correct identity on new photos.

## Multiview matching within strict mode

Set `IMMICH_FACE_MULTIVIEW=true` alongside `IMMICH_FACE_STRICT=true`. Disabling the multiview flag restores the strict-only policy. The current replay compares these two modes.

Single-photo acceptance remains at 0.20. The existing two-photo rule at 0.30 still applies. When all eligible neighbors agree, a previously held face may also qualify using two distinct other assets with a mean distance at most 0.30 or three within 0.32. The closest two distances must be within 0.06 for either additional rule. When twelve or more neighbors fill the search and none is within 0.20, up to 65 assigned hits are checked for another group within 0.10 of the closest assigned distance, capped at the configured maximum. A competing group vetoes the assignment. The same-photo guard still runs.

| Replay | Strict assigned | Strict disagreements | Multiview assigned | Multiview disagreements |
|---|---:|---:|---:|---:|
| Original 2,810 | 1,388 | 0 | 1,422 | 0 |
| Original 6,000 | 2,763 | 0 | 2,876 | 0 |
| Additional 10,000 A | 4,512 | 1 | 4,695 | 0 |
| Additional 10,000 B | 4,490 | 1 | 4,663 | 0 |
| Additional 10,000 C | 4,571 | 0 | 4,727 | 0 |
| Final 10,000 | 4,487 | 0 | 4,632 | 0 |

The original 8,810 targets were replayed against the current index. Strict-only coverage was 47.12% versus 48.79%. The first five sets informed development. The final 10,000 targets were held back until the last rule was fixed. The additional sets used a stable hash ordering of other visible assigned machine-learning faces. There was no target ID overlap. The library, people and reference photos can overlap. The replay uses current stored groups as a proxy and makes no writes. Total coverage was 45.51% versus 47.15%. These figures do not measure ground-truth identity or guarantee future agreement.

## Additional support and crowded searches

Enable `IMMICH_FACE_CORROBORATE=true` with both strict and multiview enabled. Disable just this flag to revert. The current replay now compares multiview against this additional rule. Earlier results above correspond to the replay version at each release.

One matching picture still requires distance at most 0.20. Each other asset contributes only its nearest eligible face. If fewer than twelve distinct reference photos are present, the additional rule accepts two references within 0.26 and 0.40 respectively, or 0.29 and 0.36. It can also use five references with the nearest within 0.32, third within 0.35 and fifth within 0.38. The configured maximum distance always caps the eligible pool.

When twelve distinct reference photos fill the available neighbor slots, weaker matches need three photos within 0.30 or a pair within 0.30 whose closest distance is at most 0.25 or whose distances differ by at most 0.03. Competing groups, same-photo conflicts and the wider rival search remain guarded.

| Evaluation set | Previous assignments | Previous disagreements | New assignments | New disagreements |
|---|---:|---:|---:|---:|
| Original 48,810 | 23,031 | 0 | 23,432 | 0 |
| Additional 40,000 | 18,853 | 4 | 19,220 | 0 |
| Final 10,000 | 4,829 | 1 | 4,907 | 0 |
| Combined 98,810 | 46,713 | 5 | 47,559 | 0 |

The first two sets informed development. The last 10,000 target IDs were disjoint and first evaluated after the rule was fixed. Groups and reference pictures may overlap. Existing labels were hidden from the match decision for each target and compared afterwards. This measures agreement with stored groups, not independently verified identities. The previous policy was rerun on the current library, so its baseline differs slightly from older measurements. No existing labels were rewritten by the replay.
