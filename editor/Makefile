# Run from the IDE root with GNU Make 4.2 or newer.
repository := https://github.com/bloody-solutions/bloody-editor.git
checkout := .build/bloody-editor
override revision := $(strip $(file <editor/revision))
ifneq ($(words $(revision)),1)
$(error Expected a single full commit SHA in editor/revision)
endif

.PHONY: editor desktop wasm
editor:
	grep -Exq '[0-9a-f]{40}' editor/revision
ifneq ($(revision),$(file <$(checkout)/.git/HEAD))
	git init -q $(checkout)
	git -C $(checkout) fetch -q --no-tags --depth=1 $(repository) $(revision)
	git -C $(checkout) checkout -q --detach $(revision)
endif
	git -C $(checkout) diff --exit-code --stat $(revision) --

# Export only tracked Blood sources into each freshly cleared workspace.
desktop wasm: editor
	mkdir -p .build/$@/editor
	git -C $(checkout) archive --format=tar --output=../$@/editor.tar $(revision):core '*.blood'
	tar -xf .build/$@/editor.tar -C .build/$@/editor
	rm .build/$@/editor.tar
