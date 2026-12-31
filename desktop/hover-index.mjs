// Packaging only. Resolve the same reference sources, signatures and type
// metadata as browser/host/symbols.js once, before the editor starts.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { reference } from '../browser/host/reference.js';
import { webCatalogue } from '../browser/host/web-catalogue.mjs';

const library = JSON.parse(readFileSync(new URL('../browser/catalogue/std.json', import.meta.url), 'utf8'));
library.push(...JSON.parse(gunzipSync(Buffer.from(webCatalogue(), 'base64'))));
const records = new Map();
const common = new Set('bool str i8 i16 i32 i64 u8 u16 u32 u64 f16 f32 f64 buf simd Vec Box Option Map Result Set Some None Ok Err Copy Eq Ord Show Discard'.split(' '));
const spaces = {
    std: 'Blood standard library.',
    'std.sys': 'System services for files, time, processes and input/output.',
    'std.text': 'UTF-8 text, character and string operations.',
    'std.num': 'Numeric conversions, parsing and arithmetic.',
    'std.os': 'Operating system interfaces.',
    'std.bytes': 'Byte buffers, slices and byte-level operations.',
    web: 'Blood web framework for static sites, server rendering and interactive WASM islands.',
    'web.host': 'Export a bw_call entry point and dispatch browser events to one app or several islands.',
    'web.slots': 'Render reusable HTML templates and update dynamic slots directly.',
    'web.build': 'Build a static site with hashed assets and the runtime required by each page.',
    'web.dev': 'Run a local development server with hot reload for WASM, CSS and server code.',
    'web.http': 'Serve HTML, compressed assets and event streams from a native Blood server.',
    'web.worker': 'Handle requests and build responses for Cloudflare Workers.',
    'web.sync': 'Synchronise client state using HTTP requests, event streams and retries.',
};

for (const item of library) {
    const { name, signature, kind, description, path, line, receiver } = item;
    const origin = kind + ' · ' + path + ':' + line;
    const result = name.startsWith('web.') ? (item.resolved || item.returns || item.type) :
        kind === 'field' || kind === 'constant' ? signature.match(/:\s*([^=]+)/)?.[1] :
        signature.match(/\)\s*->\s*(.+?)(?=\s+(?:needs|fails|requires|ensures|where|from)\b|\s*\{|$)/)?.[1];
    const record = [signature, description || '', origin, result || '', item.options || ''];
    records.set(name, record);
    if (receiver) records.set('#' + receiver + '.' + name.split('.').at(-1), record);
    for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
        const part = name.slice(0, dot);
        if (!records.has(part)) records.set(part, ['namespace ' + part,
            spaces[part] || 'Blood standard library namespace. Type a dot to see its members.', 'namespace']);
    }
}

for (const [name, docs] of Object.entries(reference)) {
    const declared = records.get('std.' + name) || records.get(name);
    const kind = name.startsWith('@') ? 'attribute' : common.has(name) ? 'type' : 'keyword';
    records.set(name, [declared?.[0] || name, docs, declared?.[2] || kind, declared?.[3] || '', declared?.[4] || '']);
}
const rows = [];
for (const key of [...records.keys()].sort()) {
    if (!/^[\x21-\x7e]+$/.test(key)) throw Error('Invalid hover key: ' + key);
    const fields = records.get(key).map(value => value.replace(/\s+/gu, ' ').trim());
    rows.push([key, ...fields].join('\t'));
}
if (!records.has('std.sys.Stdio.write_out') || !records.has('#Vec.push') || !records.has('@derive') ||
    !records.has('#web.View.button') || !records.has('web.build.Site'))
    throw Error('Incomplete Blood reference');
writeFileSync(process.argv[2], rows.join('\n') + '\n');
