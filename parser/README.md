# Bloide syntax diagnostics

This independent Blood package embeds the surface parser from Anomaly Blood v0.0.26. It parses one buffer without access to files, the network, or any running compiler. It does not resolve imports, check types or run user code.

Build using Blood 0.0.26 with Clang 19 and wasm-ld available, then run the integration tests with Node.

```sh
blood check
blood build bloide_parser --emit cdylib --target wasm32-unknown-unknown --opt z -o parse.wasm
node test.mjs
```

Call `__wasm_call_ctors()` once after instantiation. The exports `parse` (source) and `parse_manifest` (a single value) accept pointer and length pairs for UTF-8 input and a separate writable buffer. They return the UTF-8 length of the JSON result or zero on insufficient output space or invalid UTF-8. Memory belongs to the caller. The result is a list of first-error diagnostics shaped like `{"start":2,"end":3,"message":"..."}`. Offsets are byte positions, end-exclusive. An empty span marks an insertion point.

The `parse_calls` export takes three pointer and length pairs for the source, a callee name and the output buffer. It returns up to 1,024 unqualified call or constructor spans as JSON with byte offsets `start` and `end`. It ignores patterns, implicit variants, quoted code and closure parameters that shadow the name. The editor checks project and local declarations before suggesting a qualification.

## Provenance

Files under `engine/upstream/` come from [anomalyco/blood v0.0.26](https://github.com/anomalyco/blood/tree/v0.0.26/compiler), under the included MIT licence. The source subset comprises `syntax/parse*`, `syntax/surface*` and the relevant declarations from `ir/id.blood`, `ir/sig.blood`, `codec/nominal.blood`, `codec/type/derive.blood` and `bir/bir_ops_gen.blood`. Internal struct fields used by the parser are public here so this package can be checked outside the compiler workspace. The parser algorithm is unchanged. The local adapter in `engine/glue.blood` provides the small subset of diagnostic and ownership types the parser uses.
