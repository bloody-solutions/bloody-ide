.PHONY: check check-web check-desktop benchmark editor classic wasm desktop

ifneq ($(wildcard /usr/bin/clang-19),)
export BLOOD_CC ?= /usr/bin/clang-19
endif
ifneq ($(wildcard /usr/bin/wasm-ld-19),)
export BLOOD_WASM_LD ?= /usr/bin/wasm-ld-19
endif

check: check-web check-desktop

editor:
	$(MAKE) -f editor/Makefile

classic: editor
	cp .build/bloody-editor/web/*.js .build/bloody-editor/web/test-*.mjs .build/bloody-editor/web/document.wasm browser/host/blood-editor/

wasm: editor
	$(MAKE) -C wasm-build release

desktop: editor
	$(MAKE) -C desktop-build release

check-web: classic wasm
	npm ci --prefix browser/host --ignore-scripts
	bash pages/check.sh

check-desktop: export BLOIDE_FETCH_WGPU := 1
check-desktop: editor
	$(MAKE) -C editor test
	$(MAKE) -C desktop-build check
	$(MAKE) -C desktop-build test
	$(MAKE) -C desktop-build release

benchmark: editor
	$(MAKE) -C .build/bloody-editor benchmark
