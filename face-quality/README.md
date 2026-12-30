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
