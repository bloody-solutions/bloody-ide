"""Generate Bloide's offline standard library cards from a Blood 0.0.26 checkout."""
import argparse
import gzip
import json
import re
import shutil
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
KINDS = {"fn": "function", "refined": "type", "const": "constant"}
# The compiler includes implementation details in the public map. Keep user-facing APIs.
SKIP = re.compile(r'^std\.(?:rt|meta|perf|hot|sim|ffi)(?:\.|$)|'
                  r'\.(?:internal|[A-Za-z]+Sys|[A-Za-z]+Bridge)(?:\.|$)|'
                  r'\.(?:_|pal_|win32_|wasi_|linux_stat_|darwin_stat_|stat_layout)')
# Brief editor hints for common declarations without a leading doc comment.
HINTS = {
    "std.Vec": "A growable sequence of values of one type.",
    "std.Vec.new": "Creates an empty vector.",
    "std.Vec.push": "Appends one value to the end of the vector.",
    "std.Vec.reserve_u8": "Reserves space for additional bytes.",
    "std.Vec.with_capacity_u8": "Creates an empty byte vector with reserved capacity.",
    "std.Vec.with_capacity_default": "Creates an empty vector with reserved capacity.",
    "std.Map.index_of_opt": "Returns the index of the key, or `None` if absent.",
    "std.sys.Fs.close": "Closes a file and consumes its descriptor.",
    "std.sys.Fs.read_link": "Reads the target of a symbolic link.",
    "std.sys.Net.close": "Closes the socket and consumes its descriptor.",
    "std.bytes.Bytes.len": "Returns the number of bytes in the buffer.",
    "std.bytes.Bytes.is_empty": "Checks whether the buffer is empty.",
    "std.bytes.Bytes.push_byte": "Appends a single byte.",
    "std.bytes.Bytes.push_bytes": "Appends all bytes in the slice.",
    "std.bytes.Bytes.push_str": "Appends the UTF-8 bytes of the string.",
    "std.bytes.Bytes.with_capacity": "Creates an empty byte buffer with reserved capacity.",
    "std.text.push_ascii": "Appends an ASCII character.",
    "std.text.push_char": "Appends a Unicode scalar in UTF-8.",
    "std.text.next_grapheme": "Returns the next grapheme boundary as a byte offset.",
    "std.text.ascii_lower": "Converts an ASCII capital letter to lower case.",
    "std.text.ascii_upper": "Converts an ASCII lower-case letter to upper case.",
    "std.text.eq_ignore_ascii_case": "Compares two strings ignoring ASCII case.",
    "std.Vec.any": "Checks whether any element satisfies the predicate.",
    "std.Vec.dedup": "Removes consecutive duplicate values.",
    "std.Map": "Stores values by key. Iteration follows insertion order until removal.",
    "std.Set": "A collection of distinct values.",
    "std.Set.new": "Creates an empty set.",
    "std.Option": "An optional value, either `Some` or `None`.",
    "std.Option.get": "Returns the value, or fails with `NotFound` if absent.",
    "std.Option.is_some": "Checks whether the option holds a value.",
    "std.Option.filter": "Keeps a present value only if it passes the predicate.",
    "std.Result.error": "Returns the stored error, or fails with `NotFound` for `Ok`.",
    "std.sys.Fs.read": "Reads the entire file as bytes.",
    "std.sys.Fs.read_text": "Reads a UTF-8 file. Invalid UTF-8 fails with `std.Malformed`.",
    "std.sys.Fs.remove": "Removes the entry at the given path.",
    "std.sys.Fs.rename": "Renames or moves a filesystem entry.",
    "std.text.concat": "Joins two strings into one.",
    "std.text.push": "Appends text to a mutable string.",
    "std.text.contains": "Checks whether the string contains the given substring.",
    "std.text.starts_with": "Checks whether the string starts with the given prefix.",
    "std.text.ends_with": "Checks whether the string ends with the given suffix.",
    "std.text.find": "Returns the first matching byte offset or fails with `NotFound`.",
    "std.text.rfind": "Returns the last matching byte offset or fails with `NotFound`.",
}
for owner, item in [("Vec", "element"), ("Set", "element"), ("Map", "key")]:
    HINTS[f"std.{owner}.contains"] = f"Checks whether the {item} is present."
    HINTS[f"std.{owner}.len"] = f"Returns the number of {item}s."
    HINTS[f"std.{owner}.is_empty"] = f"Checks whether there are no {item}s."


def clean(text):
    return " ".join(text.split()).translate({0x2019: "'", 0x2018: "'", 0x2014: ", "})


def summary(doc):
    doc = re.sub(r'\[\[([\w.#]+)\]\]', r'`\1`', clean(doc))
    if len(doc) > 230:
        doc = doc[:226].rsplit(" ", 1)[0].rstrip(",.:;") + "..."
    if doc.count("`") % 2:
        doc = doc.replace("`", "")
    return doc


def classify(name, sig):
    """Only attach a receiver when the first argument matches the owner."""
    parent = name.rsplit(".", 1)[0]
    owner = parent.rsplit(".", 1)[-1]
    receiver = {"std.text": "str", "std.slice": "[T]"}.get(parent, owner)
    first = re.search(r'\(\s*(?:(?:move|mut|view)\s+)?[\w#]+:\s*(?:view )?([\w.#]+|\[T\])', sig)
    if first and first[1].split(".")[-1] == receiver:
        return receiver


def include(output, file, line, name, sig, kind, doc="", receiver=None):
    if not name.startswith("std.") or SKIP.search(name):
        return
    name = name.replace("std.test.", "std.r#test.")
    sig = clean(sig.removeprefix("pub ")).replace("std.test.", "std.r#test.")
    sig = sig.replace("( ", "(").replace(", )", ")").replace(" )", ")")
    if kind == "function":
        receiver = classify(name, sig)
        if receiver:
            kind = "method"
    row = dict(name=name, signature=sig, kind=kind,
               description=summary(doc or HINTS.get(name, "")), path=file, line=line)
    if receiver:
        row["receiver"] = receiver
    output.setdefault(name, row)


def docs_before(s):
    lines = []
    for line in reversed(s.rstrip().splitlines()):
        line = line.strip()
        if line.startswith("@"):
            continue
        if not line.startswith("///"):
            break
        lines.append(line[3:].strip())
    return re.split(r"(?<=[.!?])\s+", " ".join(reversed(lines)), 1)[0]


HEADER = re.compile(r'^(?:@[^\n]*? )?(?:pub )?(?:(?:shareable|linear|extern) )*'
                    r'(fn|struct|enum|trait|service|layer|type|const|bundle) ([\w.#]+)')


def source_index(src):
    """Match compiler-qualified names to declaration lines, including raw identifiers."""
    result = {}
    namespace = ""
    pos = 0
    for line, text in enumerate(src.splitlines(keepends=True), 1):
        if ns := re.match(r'^namespace ([\w.#]+)', text):
            namespace = ns[1].replace("r#", "")
        if m := HEADER.match(text):
            name = m[2].replace("r#", "")
            if not name.startswith("std.") and namespace:
                name = namespace + "." + name
            result[name] = (line, pos + m.end())
        pos += len(text)
    return result


def body_of(src, start):
    """Bound a type's member scan by its unindented closing brace."""
    begin = src.index("{", start) + 1
    rest = src[begin:]
    inline = rest.split("\n", 1)[0].strip()
    if inline.endswith("}"):
        return "    " + inline[:-1].strip()
    return rest.split("\n}", 1)[0]


def service_ops(output, file, line, name, body):
    # The compiler lists a service once. Read public operation headers from its body.
    for m in re.finditer(r"(?m)^    (?:@[^\n]*? )?(?:pub )?fn ([\w#]+)", body):
        tail = body[m.end():]
        boundary = re.search(r'(?<!\bfrom )(?<!\bfails )(?<!\bneeds )\{|;|\s+=\s*"|\n    (?=\S)', tail)
        if not boundary:
            continue
        head = tail[:boundary.start()].strip()
        head = re.sub(r"//[^\n]*", "", head)
        full = name + "." + m[1]
        if head.startswith("(") or head.startswith("<"):
            include(output, file, line + body.count("\n", 0, m.start()), full,
                    "fn " + full + head, "function", docs_before(body[:m.start()]))


def members(output, file, line, name, body, kind):
    """Index simple public fields and enum cases, leaving complex forms to the type."""
    if "\n" not in body and re.fullmatch(r'\s*[A-Z]\w*(?:,\s*[A-Z]\w*)+\s*', body) and kind == "enum":
        for key in body.split(","):
            full = name + "." + key.strip()
            include(output, file, line, full, full, "variant")
        return
    for m in re.finditer(r'(?m)^    (?:pub )?([\w#]+)([^\n]*)', body):
        key, rest = m[1], m[2].strip().rstrip(",")
        if key == "priv":
            continue
        full = name + "." + key
        desc = docs_before(body[:m.start()])
        at = line + body.count("\n", 0, m.start())
        if kind == "struct":
            rest = rest.split(" = ")[0]
        if kind == "struct" and re.fullmatch(r':\s*(?:view )?[\w.#]+(?:<[^<>]+>)?|:\s*\[\w+\]', rest):
            include(output, file, at, full, key + rest, "field", desc, name.split(".")[-1])
        if kind == "enum" and (not rest or re.fullmatch(r'\{[^{}]*\}', rest)):
            if not re.search(r'\bpriv\b', rest):
                include(output, file, at, full, full + " " + rest, "variant", desc)


def catalogue(root, rows):
    output, sources = {}, {}
    for item in rows:
        kind, name = item["kind"], item["name"]
        if item["visibility"] != "pub" or kind == "impl" or not name.startswith("std.") or SKIP.search(name):
            continue
        file = item["file"]
        if file not in sources:
            src = (root / file).read_text()
            sources[file] = (src, source_index(src))
        src, index = sources[file]
        line, start = index[name]
        include(output, file, line, name, item["sig"], KINDS.get(kind, kind), item.get("doc", ""))
        if kind not in {"service", "trait", "enum", "struct"}:
            continue
        body = body_of(src, start)
        if kind in {"service", "trait"}:
            service_ops(output, file, line, name, body)
        else:
            members(output, file, line, name, body, kind)
    lines = {file: src.splitlines() for file, (src, _) in sources.items()}
    for record in output.values():
        text = lines[record["path"]][record["line"] - 1]
        assert record["name"].split(".")[-1].removeprefix("r#") in text, record
    return dict(sorted(output.items()))


def check(items):
    assert all(v["signature"] and "\n" not in v["signature"] for v in items.values())
    for name in ("std.sys.Fs.read_text", "std.sys.Stdio.write_out", "std.sys.Clock.now",
                 "std.os.args", "std.num.parse_u64", "std.Vec.new", "std.Map.new"):
        assert items[name]["kind"] == "function" and "receiver" not in items[name], name
    for name, receiver in [("text.split", "str"), ("text.len", "str"), ("Vec.push", "Vec"),
                           ("Map.insert", "Map"), ("Set.contains", "Set"), ("Result.ok", "Result"),
                           ("Option.map", "Option"), ("bytes.Bytes.push_byte", "Bytes"),
                           ("sys.DirEntry.name", "DirEntry"), ("u64.to_f64", "u64")]:
        assert items["std." + name]["receiver"] == receiver, name
    assert items["std.sys.Stdio.write_out"]["signature"] == "fn std.sys.Stdio.write_out(bytes: [u8]) fails { std.sys.IoError }"
    assert items["std.sys.Clock.now"]["description"].startswith("Nanoseconds")
    assert items["std.Map.keys"]["kind"] == "method"
    assert items["std.sys.Stdio.write_out"]["line"] == 174
    assert items["std.Ordering.Less"]["kind"] == "variant"
    assert items["std.Option.Some"]["kind"] == "variant"
    assert not set(items) & {"std.sys.Stdio.write_out_progress", "std.sys.Fs.read_prealloc_fd",
                             "std.Map.table", "std.bytes.Bytes.data"}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("--map", type=Path, help="Reuse a matching compiler JSON report")
    args = parser.parse_args()
    root = args.checkout.resolve()
    if args.map:
        raw = args.map.read_bytes()
    else:
        raw = subprocess.check_output(["blood", "--json", "map", "--sig", "--docs",
                                       "--limit", "50000", "std/"], cwd=root)
    items = catalogue(root, json.loads(raw)["sigs"])
    check(items)
    data = json.dumps(list(items.values()), ensure_ascii=False, separators=(",", ":")).encode()
    (HERE / "std.json").write_bytes(data)
    for notice in ("LICENSE", "THIRD-PARTY-NOTICES.md", "UNICODE-LICENSE.txt"):
        shutil.copyfile(root / notice, HERE / notice)
    print(f"{len(items)} symbols, {len(data):,} bytes ({len(gzip.compress(data)):,} gzipped)")


if __name__ == "__main__":
    main()
