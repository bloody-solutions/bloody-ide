# Blood standard library catalogue

Bloide ships a static index of public symbols from the
[Blood v0.0.26 standard library](https://github.com/anomalyco/blood/tree/v0.0.26/std).
The signatures, documentation excerpts and bundled Blood sources are
copyright 2026 Anomaly and distributed under the [MIT licence](LICENSE).
Bundled data and algorithms also carry the upstream [third-party notices](THIRD-PARTY-NOTICES.md)
and [Unicode licence](UNICODE-LICENSE.txt).

The generator reads the compiler's JSON report from `blood map --sig --docs`.
It matches declarations to source lines, extracts public service and trait
operations, and adds simple struct fields and enum cases. It excludes private
declarations, compiler implementations and selected internal namespaces.
Descriptions use short upstream summaries, with a few handwritten hints for
undocumented everyday calls.

Each entry in `std.json` contains a qualified `name`, `signature`, `kind`,
`description`, source `path` and one-based `line`. An optional `receiver`
identifies an instance method or field. Receiver matching uses the first
parameter and the owning type, including the `std.text` companion for `str`.
This is a completion aid. Generic trait resolution, platform availability
and complex nested fields still need the compiler.

## Rebuild

With Python 3.10+ and Blood 0.0.26 on the path, run these commands from
this directory against a matching source checkout.

```sh
python3 generate.py /path/to/blood
python3 bundle_sources.py /path/to/blood
```

The generator checks the location of every symbol, representative signatures,
receiver matching and private-member exclusions. The second command packages
the referenced source files as individual gzip streams in `sources.json`.
