import json
import os
from collections import defaultdict
from pathlib import Path

import cv2

os.umask(0o077)
cv2.setNumThreads(1)
groups = defaultdict(list)
scores = {f['fid']: f['result'] for f in map(json.loads, open('scores.jsonl'))}
for item in map(json.loads, open('candidates.jsonl')):
    groups[item['gid']].append(item)


def choose(items):
    if any(i['fid'] not in scores for i in items):
        return None
    old = next((i for i in items if i['fid'] == i['old']), None)
    best, value = old, -1
    for f in items:
        score = scores[f['fid']]
        if not score:
            continue
        current = f['fid'] == f['old']
        if not current and (f['copies'] > 1 or f['distance'] > 0.4 or f['size'] < 32):
            continue
        if not current and old and f['size'] < old['size'] * 0.7:
            continue
        rank = score['quality'] + (7 if current else 0)
        if not current and (rank < 49 or score['symmetry'] < 0.35):
            continue
        if rank > value:
            best, value = f, rank
    return best


def thumbnail(f):
    image = cv2.imread('crops/' + f['fid'] + '.png')
    side = image.shape[0]
    scale = side / (2 * int(max(f['r'] - f['x'], f['b'] - f['y']) * 0.8))
    half = int(min(250, side, 2.2 * max(f['r'] - f['x'], f['b'] - f['y'])) / 2)
    center = side // 2
    if half < 8:
        return None
    edge = min(center, int(max(f['r'] - f['x'], f['b'] - f['y']) * 1.1 * scale))
    crop = image[center-edge:center+edge, center-edge:center+edge]
    return cv2.resize(crop, (2 * half, 2 * half), interpolation=cv2.INTER_AREA)


outdir = Path('output')
outdir.mkdir(exist_ok=True)
with open('selection.tmp', 'w') as out:
    for items in groups.values():
        chosen = choose(items)
        if not chosen:
            continue
        target = outdir / (chosen['fid'] + '.webp')
        if not target.exists():
            crop = thumbnail(chosen)
            if crop is None or not cv2.imwrite(str(target), crop, [cv2.IMWRITE_WEBP_QUALITY, 86]):
                continue
        print(json.dumps(chosen), file=out)
os.replace('selection.tmp', 'selection.jsonl')
print('ready', sum(1 for line in open('selection.jsonl')))
