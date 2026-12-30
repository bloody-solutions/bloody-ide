"""Append the browser's sealed Blood sysroot as a single WASM custom section."""
from pathlib import Path
from struct import pack
import sys


def leb128(n):
    encoded = bytearray()
    while n >= 128:
        encoded.append(128 | (n & 127))
        n >>= 7
    encoded.append(n)
    return bytes(encoded)


def embed(wasm, store, dest):
    image, = (store / 'k2-std').glob('*/genesis.k2')
    name = b'bloide.std.v1'
    payload = bytearray(leb128(len(name)) + name)
    for path in (store / 'sysroot.k2', image, image.parent / 'backing.pack', image.parent / 'std.names'):
        data = path.read_bytes()
        if not 0 < len(data) <= 64 * 1024 * 1024:
            raise ValueError(f'Invalid Blood image component {path}')
        payload.extend(pack('<I', len(data)))
        payload.extend(data)
    raw = wasm.read_bytes()
    if not raw.startswith(b'\0asm\1\0\0\0') or name in raw:
        raise ValueError('Expected an unpackaged Bloide WASM compiler')
    with dest.open('wb') as out:
        out.write(raw)
        out.write(b'\0' + leb128(len(payload)))
        out.write(payload)


if __name__ == '__main__':
    embed(*(Path(arg) for arg in sys.argv[1:]))
