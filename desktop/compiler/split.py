"""Remove the bundled standard library section before ahead-of-time compilation."""
import hashlib
from pathlib import Path
import sys

data = Path(sys.argv[1]).read_bytes()
if hashlib.sha256(data).hexdigest() != 'dae4d4b274b483c2fe42872010e2a1c6f9501ee902ab85fda7724afec4d3edd1':
    raise ValueError('Expected the same pinned Blood 0.0.26 module used by Bloide Pages')

def size(offset):
    value = 0
    for shift in range(0, 35, 7):
        byte = data[offset]
        offset += 1
        value |= (byte & 127) << shift
        if byte < 128:
            return value, offset
    raise ValueError('Invalid section length')

start = 8
while start < len(data):
    count, at = size(start + 1)
    end = at + count
    if data[start] == 0:
        n, at = size(at)
        if data[at:at+n] == b'bloide.std.v1':
            Path(sys.argv[2]).write_bytes(data[:start] + data[end:])
            Path(sys.argv[3]).write_bytes(data[at+n:end])
            break
    start = end
else:
    raise ValueError('Compiler lacks its standard library')
