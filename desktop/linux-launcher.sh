#!/bin/sh
# Start the native Blood app with its matching loader. Never put bundled
# system libraries on the LD_LIBRARY_PATH inherited by compiler processes.
set -eu
here=$(readlink -f -- "$0")
dir=${here%/*}/runtime
loader=$dir/ld-linux-x86-64.so.2
program=$dir/bloide
if [ ! -x "$loader" ] || [ ! -r "$dir/software/lvp_icd.json" ]; then
    echo 'Bloide needs its runtime directory. Extract the complete Linux archive.' >&2
    exit 1
fi

# The library data paths compiled into Debian do not exist on every distro.
# Preserve explicit working desktop overrides.
if [ ! -r "${XKB_CONFIG_ROOT:-}/rules/evdev" ]; then export XKB_CONFIG_ROOT="$dir/xkb"; fi
if [ ! -r "${XLOCALEDIR:-}/compose.dir" ]; then export XLOCALEDIR="$dir/locale"; fi
if [ ! -r "${FONTCONFIG_FILE:-}" ]; then export FONTCONFIG_FILE="$dir/fonts.conf"; fi

mode=auto
case ${1:-} in
    --software) mode=software; shift ;;
    --system-gpu) mode=system; shift ;;
esac
# Starting in the unpacked folder opens the example as a real project.
# Invocations from any other directory still edit that directory.
if [ "$#" -eq 0 ] && [ "$(pwd -P)" = "${here%/*}" ] && [ -f example/package.blood ]; then
    set -- example
fi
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

# Never load our LLVM or libstdc++ into a host graphics driver. Only pay
# for a system attempt when a GPU or a configured driver is visible.
if [ "$mode" = auto ]; then
    mode=software
    for device in /dev/dri/renderD* /dev/nvidiactl /dev/dxg; do
        if [ -r "$device" ]; then mode=prefer-system; break; fi
    done
    if [ -n "${VK_DRIVER_FILES:-}${VK_ICD_FILENAMES:-}${VK_ADD_DRIVER_FILES:-}" ]; then
        mode=prefer-system
    fi
fi
if [ "$mode" != software ]; then
    if [ -d /run/opengl-driver/share/vulkan/icd.d ]; then
        export VK_ADD_DRIVER_FILES="${VK_ADD_DRIVER_FILES:+$VK_ADD_DRIVER_FILES:}/run/opengl-driver/share/vulkan/icd.d"
    fi
    paths='$ORIGIN'"${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}:/run/opengl-driver/lib"
    if [ "$mode" = system ]; then exec "$loader" --library-path "$paths" "$program" "$@"; fi
    status=0
    "$loader" --library-path "$paths" "$program" "$@" || status=$?
    # Only failed window initialisation returns 2. Never restart an opened
    # editor or retry a bad project, crash or user cancellation.
    if [ "$status" != 2 ]; then exit "$status"; fi
    echo 'Bloide is retrying with the bundled CPU renderer.' >&2
fi

unset VK_ICD_FILENAMES VK_ADD_DRIVER_FILES VK_LOADER_DRIVERS_SELECT VK_LOADER_DRIVERS_DISABLE
export VK_DRIVER_FILES="$dir/software/lvp_icd.json"
export VK_LOADER_LAYERS_DISABLE='~implicit~'
exec "$loader" --library-path '$ORIGIN:$ORIGIN/software' "$program" "$@"
