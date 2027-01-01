.PHONY: check check-web check-desktop benchmark

check: check-web check-desktop

check-web:
	npm ci --prefix browser/host --ignore-scripts
	bash pages/check.sh

check-desktop:
	BLOIDE_FETCH_WGPU=1 bash desktop/build.sh check
	BLOIDE_FETCH_WGPU=1 bash desktop/build.sh test

benchmark:
	@set -eu; \
	baseline=$$(mktemp -d); \
	trap 'rm -rf -- "$$baseline"' EXIT; \
	npm install --prefix "$$baseline" --ignore-scripts --no-audit --no-fund \
	    @codemirror/state@6.7.6 @codemirror/commands@6.11.2; \
	node browser/host/blood-editor/benchmark.mjs "$$baseline"
