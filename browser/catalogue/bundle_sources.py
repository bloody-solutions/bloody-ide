"""Bundle the .blood files referenced by std.json for offline definition lookup."""
import base64
import gzip
import json
from pathlib import Path
import sys
base = Path(__file__).parent
repo = Path(sys.argv[1])
symbols = json.loads((base / 'std.json').read_text())
sources = {}
for path in sorted({s['path'] for s in symbols if s.get('path')}):
    assert path.startswith('std/') and '..' not in path
    content = (repo / path).read_bytes()
    sources[path] = base64.b64encode(gzip.compress(content, compresslevel=9,mtime=0)).decode()
(base / 'sources.json').write_text(json.dumps(sources, separators=(',',':')))
print(len(sources), 'standard library files')
