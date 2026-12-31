// Build the native lookup table from the same API and language references
// as the browser. The packaged editor reads sorted records, with no JS host.
import { readFileSync, writeFileSync } from 'node:fs';
import { reference } from '../browser/host/reference.js';

const library = JSON.parse(readFileSync(new URL('../browser/catalogue/std.json', import.meta.url), 'utf8'));
const records = new Map();
for (const item of library) {
    const { name, signature, kind, description, path, line, receiver } = item;
    const origin = kind + '   ·   ' + path + ':' + line;
    const record = [signature, description || '', origin];
    records.set(name, record);
    if (receiver) records.set('#' + receiver + '.' + name.split('.').at(-1), record);
    for (let dot = name.indexOf('.'); dot >= 0; dot = name.indexOf('.', dot + 1)) {
        const part = name.slice(0, dot);
        if (!records.has(part)) records.set(part, ['namespace ' + part, '', 'Blood   ·   standard library']);
    }
}

for (const [name, docs] of Object.entries(reference)) {
    const declared = records.get('std.' + name) || records.get(name);
    const kind = name.startsWith('@') ? 'attribute' : 'language reference';
    records.set(name, [declared?.[0] || name, docs, declared?.[2] || 'Blood   ·   ' + kind]);
}
const rows = [];
for (const key of [...records.keys()].sort()) {
    if (!/^[\x21-\x7e]+$/.test(key)) throw Error('Invalid hover key: ' + key);
    const fields = records.get(key).map(value => value.replace(/\s+/gu, ' ').trim());
    rows.push([key, ...fields].join('\t'));
}
if (!records.has('std.sys.Stdio.write_out') || !records.has('#Vec.push') || !records.has('@derive'))
    throw Error('Incomplete Blood reference');
writeFileSync(process.argv[2], rows.join('\n') + '\n');
