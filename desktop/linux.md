# Linux desktop

The x86-64 package needs Wayland or X11. Keep `runtime/` beside the launcher.

## Graphics

- The bottom bar and terminal report the active adapter. GPU means hardware acceleration, CPU means software rendering and Unknown means the backend could not identify it.
- The launcher tries system Vulkan first when it finds a device or configured driver. On NixOS it checks `/run/opengl-driver` and uses the system loader and glibc when compatible.
- With an accessible render node, Bloide can fall back to bundled Mesa drivers for AMD, Intel, Nouveau and Virtio. Proprietary NVIDIA drivers must come from the system.
- With no usable device or driver, Bloide falls back to Lavapipe on the CPU.
- Put `--graphics` before the project path to print driver attempts, `--system-gpu` to disable the bundled fallback or `--software` to force the CPU.
- For a headless check with Vulkan, run `.build/bloide example --headless-render .build/bloide.png --frames 2` from the repository root.

## Playback and sound

- In Blood Dracula, click a bat or castle where the pointer becomes a hand. Escape returns to the editor with open tabs intact.
- The twentieth interruption of the Countess triggers flashing imagery. Turn off **Dracula animations** for a still. Reduced motion or an unavailable OpenH264 decoder selects the illustrated version.
- **Dracula button sounds** also controls dialogue. The heart beside Bloide toggles the heartbeat separately.
- Audio uses your PulseAudio or PipeWire Pulse server. Editing continues silently if neither is available.

## Package Linux x86-64

- [Build the release](README.md#build-from-the-repository) with `BLOIDE_FETCH_WGPU=1`. The build verifies wgpu-native 29.0.1.1 for Linux x86-64 or ARM64. The packaged archive targets x86-64.
- The [packager](package-linux.sh) needs a C11 compiler, xz, GNU tar, gzip, sha256sum, readelf, dpkg-deb, FFmpeg with ffprobe, Node.js 24 and sharp 0.35.6 in `browser/host`.
- Artwork preparation uses Python 3, fontTools, Brotli and Playwright with Chromium. Set `BLOIDE_PYTHON` or `BLOIDE_CHROMIUM` to select installed tools.
- Include `browser/host/countess` or set `BLOIDE_FILM_CACHE` to a directory of original MP4 files. The packager verifies `films.lock`, copies H.264 frames and extracts PCM dialogue.
- Set `BLOIDE_COMPILER_WASM` and `BLOIDE_WASMTIME_ARCHIVE` to reuse verified local inputs. Packaging checks the Wasmtime 36.0.2 C API archive and the compiled module digest.
- The archive includes licences, offline sources and package digests from `linux-runtime.lock` and `linux-audio.lock`.
- The [packaged tests](test-linux.sh) need Xvfb, xauth and xdotool. They check the loader, compiler worker, software fallback, hover catalogue, settings and editing across restarts.

## Measure editing time

Run `./bloide example --bench-editor` with a display in the extracted directory. The benchmark edits an in-memory copy of 50, 5,000 and 50,000 lines. It discards 20 warm-ups and reports median and 95th percentile times for 100 edits in microseconds. Lower is better.

The [browser comparison](bench-live.py) also checks the final text. Both measure synchronous handling through layout and exclude keyboard delivery, deferred analysis, painting and presentation.
