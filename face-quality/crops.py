import concurrent.futures
import json
import os
from pathlib import Path

import cv2
import numpy as np

cv2.setNumThreads(1)
os.umask(0o077)
cache = Path('crops')
cache.mkdir(exist_ok=True)
groups = {}
for line in open('candidates.jsonl'):
    item = json.loads(line)
    groups.setdefault(item['path'], []).append(item)


def extract(pair):
    path, faces = pair
    if all((cache / (f['fid'] + '.png')).exists() for f in faces):
        return 0
    if not Path(path).resolve().is_relative_to('/data/thumbs'):
        raise ValueError('Preview outside thumbnail storage')
    frame = cv2.imdecode(np.fromfile(path, dtype=np.uint8), cv2.IMREAD_COLOR | cv2.IMREAD_IGNORE_ORIENTATION)
    if frame is None:
        return 0
    height, width = frame.shape[:2]
    done = 0
    for f in faces:
        if (width, height) != (f['iw'], f['ih']):
            continue
        cx, cy = (f['x'] + f['r']) // 2, (f['y'] + f['b']) // 2
        half = int(max(f['r'] - f['x'], f['b'] - f['y']) * 0.8)
        if half < 5 or not (0 <= cx < width and 0 <= cy < height):
            continue
        picture = frame[max(0, cy-half):cy+half, max(0, cx-half):cx+half]
        picture = cv2.copyMakeBorder(picture, max(0, half-cy), max(0, cy+half-height),
                                     max(0, half-cx), max(0, cx+half-width), cv2.BORDER_REPLICATE)
        if half > 200:
            picture = cv2.resize(picture, (400, 400), interpolation=cv2.INTER_AREA)
        dest = cache / (f['fid'] + '.png')
        tmp = dest.with_suffix('.tmp.png')
        if cv2.imwrite(str(tmp), picture):
            tmp.replace(dest)
            done += 1
    return done


def safe_extract(pair):
    try:
        return extract(pair)
    except Exception as error:
        print(type(error).__name__, flush=True)
        return 0


with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
    for i, count in enumerate(pool.map(safe_extract, groups.items())):
        if i % 250 == 0:
            print(i, len(groups), flush=True)
print('ready', len(list(cache.glob('*.png'))))
