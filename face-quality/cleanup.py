import sys
from pathlib import Path

base = Path(sys.argv[1]).resolve(strict=True)
if not base.name.startswith('run-') or base != Path.cwd().resolve():
    raise ValueError('Invalid work directory')
for folder, extension in [('crops', '.png'), ('output', '.webp')]:
    directory = base / folder
    if directory.is_symlink() or not directory.is_dir():
        continue
    for path in directory.glob('*' + extension):
        if path.is_file() and not path.is_symlink():
            path.unlink()
    directory.rmdir()
for name in ['candidates.jsonl', 'scores.jsonl', 'selection.jsonl', 'selection.tmp',
             'crops.py', 'score.py', 'choose.py', 'send.py']:
    path = base / name
    if path.is_file() and not path.is_symlink():
        path.unlink()
