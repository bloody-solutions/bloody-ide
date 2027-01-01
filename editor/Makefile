.PHONY: editor desktop wasm test
editor desktop wasm:
ifeq ($(notdir $(CURDIR)),editor)
	blood run ide_editor.main -- $@
else
	$(MAKE) -C editor $@
endif

test:
	blood test
