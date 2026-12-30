import base64
import json
import sys
from pathlib import Path

done = set()
for file in Path('.').glob('applied-*.jsonl'):
    for line in file.read_text().splitlines():
        done.add(json.loads(line)['gid'])
limit = int(sys.argv[1])
for line in open('selection.jsonl'):
    item = json.loads(line)
    if item['gid'] in done:
        continue
    data = (Path('output') / (item['fid'] + '.webp')).read_bytes()
    print(json.dumps(dict(item, webp=base64.b64encode(data).decode())))
    limit -= 1
    if not limit:
        break
