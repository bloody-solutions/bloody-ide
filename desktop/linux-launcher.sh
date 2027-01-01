#!/bin/sh
# Keep graphics libraries local to the editor. Compiler subprocesses should
# inherit the user's original LD_LIBRARY_PATH.
set -eu
here=$(readlink -f -- "$0")
dir=${here%/*}/runtime
loader=$dir/ld-linux-x86-64.so.2
program=$dir/bloide
mesa=$dir/mesa
if [ ! -x "$loader" ] || [ ! -r "$mesa/lvp_icd.json" ]; then
    echo 'Bloide needs its runtime directory. Extract the complete Linux archive.' >&2
    exit 1
fi

export BLOIDE_ASSETS="$dir"
unset BLOIDE_TRY_GPU BLOIDE_REQUIRE_GPU
# Preserve working desktop overrides on distributions with different paths.
if [ ! -r "${XKB_CONFIG_ROOT:-}/rules/evdev" ]; then export XKB_CONFIG_ROOT="$dir/xkb"; fi
if [ ! -r "${XLOCALEDIR:-}/compose.dir" ]; then export XLOCALEDIR="$dir/locale"; fi
if [ ! -r "${FONTCONFIG_FILE:-}" ]; then export FONTCONFIG_FILE="$dir/fonts.conf"; fi

mode=auto
diagnostics=false
while [ "$#" -gt 0 ]; do
    case $1 in
        --software) mode=software ;;
        --system-gpu) mode=system ;;
        --graphics) diagnostics=true ;;
        *) break ;;
    esac
    shift
done
graphics() {
    if [ "$diagnostics" = true ]; then printf 'Bloide graphics: %s\n' "$*" >&2; fi
}
# Starting in the unpacked folder opens the example as a real project.
if [ "$#" -eq 0 ] && [ "$(pwd -P)" = "${here%/*}" ] && [ -f example/package.blood ]; then
    set -- example
fi
case ${1:-} in
    --install-extension|--list-extensions) exec "$loader" --library-path "$dir" "$program" "$@" ;;
esac
headless=false
for arg do
    case $arg in --headless-render|--headless-daemon) headless=true ;; esac
done
if [ "$headless" = false ] && [ -z "${WAYLAND_DISPLAY:-}${DISPLAY:-}" ]; then
    if [ -n "${XDG_RUNTIME_DIR:-}" ] && [ -S "$XDG_RUNTIME_DIR/wayland-0" ]; then
        export WAYLAND_DISPLAY=wayland-0
    else
        echo 'Bloide needs a graphical desktop. Run it in a Wayland or X11 session.' >&2
        exit 2
    fi
fi

# Exit 2 is reserved for window initialisation. Never reopen an editor after
# a normal exit, project error, crash or user cancellation.
try_gpu() {
    status=0
    if [ "$diagnostics" = true ]; then
        "$@" || status=$?
    else
        BLOIDE_TRY_GPU=1 "$@" || status=$?
    fi
    if [ "$status" != 2 ]; then exit "$status"; fi
}

system=false
drm=false
if [ "$mode" != software ]; then
    for device in /dev/dri/renderD* /dev/nvidiactl /dev/dxg; do
        [ -r "$device" ] || continue
        system=true
        graphics "visible device $device"
        case $device in /dev/dri/renderD*) if [ -w "$device" ]; then drm=true; fi ;; esac
    done
    if [ "$mode" = system ] || [ -n "${VK_DRIVER_FILES:-}${VK_ICD_FILENAMES:-}${VK_ADD_DRIVER_FILES:-}" ]; then
        system=true
    fi
fi
if [ "$system" = true ]; then
    if [ "$diagnostics" = true ]; then export VK_LOADER_DEBUG="${VK_LOADER_DEBUG:-error,warn}"; fi
    export BLOIDE_REQUIRE_GPU=1
    sys_loader=$loader
    paths='$ORIGIN:$ORIGIN/audio'"${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
    if [ -d /run/opengl-driver ]; then
        paths="$paths:/run/opengl-driver/lib"
        for icd in /run/opengl-driver/share/vulkan/icd.d/*.json; do
            [ -r "$icd" ] || continue
            graphics "NixOS Vulkan manifest $icd"
            export VK_ADD_DRIVER_FILES="${VK_ADD_DRIVER_FILES:+$VK_ADD_DRIVER_FILES:}$icd"
        done
        # The Nix system shell already maps an exact glibc/loader pair.
        # Avoid mixing either half with ours. Check ABI compatibility first.
        if [ -r /proc/self/maps ]; then
            while read -r range perms offset dev inode path; do
                case $path in
                    /nix/store/*-glibc-*/lib/ld-linux-x86-64.so.2)
                        nixlib=${path%/*}
                        if [ -r "$nixlib/libc.so.6" ] &&
                            "$path" --library-path "$nixlib:$paths" --list "$program" >/dev/null 2>&1; then
                            sys_loader=$path
                            paths=$nixlib:$paths
                        fi
                        break ;;
                esac
            done < /proc/self/maps
        fi
    fi
    graphics "system Vulkan via $sys_loader"
    if [ "$mode" = system ]; then exec "$sys_loader" --library-path "$paths" "$program" "$@"; fi
    try_gpu "$sys_loader" --library-path "$paths" "$program" "$@"
fi

# No system driver paths, filters or implicit layers for the private ICDs.
unset VK_ICD_FILENAMES VK_ADD_DRIVER_FILES VK_LOADER_DRIVERS_SELECT VK_LOADER_DRIVERS_DISABLE
export VK_LOADER_LAYERS_DISABLE='~implicit~'
paths='$ORIGIN:$ORIGIN/mesa:$ORIGIN/audio'
if [ "$drm" = true ]; then
    drivers=
    for icd in "$mesa"/*_icd.json; do
        [ "$icd" != "$mesa/lvp_icd.json" ] || continue
        drivers="${drivers:+$drivers:}$icd"
    done
    if [ -n "$drivers" ]; then
        echo 'Bloide is retrying with bundled Mesa GPU drivers.' >&2
        export VK_DRIVER_FILES=$drivers
        graphics "bundled GPU manifests $drivers"
        try_gpu "$loader" --library-path "$paths" "$program" "$@"
    fi
fi
if [ "$system" = true ]; then echo 'Bloide is retrying with the bundled CPU renderer.' >&2; fi
unset BLOIDE_REQUIRE_GPU
export VK_DRIVER_FILES="$mesa/lvp_icd.json"
graphics "bundled CPU renderer $VK_DRIVER_FILES"
exec "$loader" --library-path "$paths" "$program" "$@"
