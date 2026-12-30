import json
import math
import os
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
from immich_ml.models.facial_recognition._ops import decode_scrfd

os.umask(0o077)
cv2.setNumThreads(1)
options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
model = ort.InferenceSession('/cache/facial-recognition/buffalo_l/v2/detection/model.onnx', options,
                             providers=['CPUExecutionProvider'])
eyes = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_eye_tree_eyeglasses.xml')
side = 256


def assess(f, photo):
    tile = cv2.resize(photo, (side, side))
    heads = model.run(None, {'image': cv2.cvtColor(tile, cv2.COLOR_BGR2RGB)[None]})
    scores, boxes, kps = (tensor[0] for tensor in decode_scrfd(heads, side))
    centers = (boxes[:, :2] + boxes[:, 2:]) / (2 * side)
    lengths = (boxes[:, 2:] - boxes[:, :2]).max(axis=1) / side
    shift = np.linalg.norm(centers - 0.5, axis=1)
    valid = (shift < 0.15) & (lengths > 0.34) & (lengths < 0.94)
    if not valid.any():
        return None
    idx = int(np.argmax(np.where(valid, scores - shift, -1)))
    confidence = float(scores[idx])
    if confidence < 0.70:
        return None
    left, right, nose, mouth_l, mouth_r = kps[idx].reshape(5, 2)
    span = float(np.linalg.norm(left - right))
    if span < 8:
        return None
    yaw = abs(float(nose[0] - (left[0] + right[0]) / 2)) / span
    tilt = abs(float(left[1] - right[1])) / span
    symmetry = max(0, 1 - 1.55 * yaw - 0.8 * tilt)
    gray = cv2.cvtColor(tile, cv2.COLOR_BGR2GRAY)
    face = cv2.resize(gray[56:200, 64:192], (96, 96), interpolation=cv2.INTER_AREA)
    sharp = min(1, math.log1p(cv2.Laplacian(face, cv2.CV_32F).var()) / 6)
    light = max(0, 1 - abs(float(face.mean()) - 130) / 125)
    eye_hits = 0
    for x, y in (left, right):
        patch = gray[max(0, int(y)-31):int(y)+31, max(0, int(x)-31):int(x)+31]
        if patch.size and len(eyes.detectMultiScale(patch, 1.1, 3, minSize=(12, 12))):
            eye_hits += 1
    quality = (25 * min(1, math.sqrt(f['size'] / 180)) + 23 * symmetry + 16 * sharp +
               8 * light + 5 * eye_hits + 18 * max(0, (confidence - 0.7) / 0.3))
    return dict(quality=round(quality, 2), confidence=round(confidence, 4), eyes=eye_hits,
                sharp=round(sharp, 3), symmetry=round(symmetry, 3))


done = set()
output = Path('scores.jsonl')
if output.exists():
    done = {json.loads(line)['fid'] for line in output.read_text().splitlines()}
with output.open('a') as out:
    for line in open('candidates.jsonl'):
        f = json.loads(line)
        path = Path('crops') / (f['fid'] + '.png')
        if f['fid'] in done or not path.exists():
            continue
        result = assess(f, cv2.imread(str(path)))
        print(json.dumps(dict(fid=f['fid'], result=result)), file=out, flush=True)
print('scored', sum(1 for line in open(output)))
