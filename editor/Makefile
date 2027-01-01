.PHONY: editor desktop wasm
editor desktop wasm:
ifeq ($(notdir $(CURDIR)),editor)
	blood run ide_editor.main -- $@
else
	$(MAKE) -C editor $@
endif
