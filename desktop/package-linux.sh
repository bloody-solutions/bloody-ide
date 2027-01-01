#!/usr/bin/env bash
# Package the x86-64 release from build.sh. No installation or root access.
set -euo pipefail
export LC_ALL=C
root=$(cd "$(dirname "$0")/.." && pwd)
bin=${1:-"$root/.build"}
out=${2:-"$root/.build/Bloide-Linux-x86_64-v10.tar.gz"}
cache=${BLOIDE_DEB_CACHE:-"$root/.build/debian"}
[[ $(uname -sm) == 'Linux x86_64' && -x "$bin/bloide" && -f "$bin/libwgpu_native.so" ]] || {
    echo 'Build on Linux x86-64 with BLOIDE_FETCH_WGPU=1 bash desktop/build.sh release first.' >&2
    exit 1
}
mkdir -p "$cache" "$(dirname "$out")"
tmp=$(mktemp -d "$(dirname "$out")/.bloide.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
app=$tmp/Bloide-v10
lib=$app/runtime
notices=$app/licences
mkdir -p "$lib" "$notices" "$tmp/sysroot"
cp "$bin"/{bloide,libwgpu_native.so} "$lib/"
bash "$root/desktop/compiler/build.sh" "$lib" "$notices"
cp -R "$root/example" "$app/"
# Keep a pristine copy separate from the editable example. Avoid embedding
# local files, permissions or timestamps from the packaging machine.
"${BLOIDE_PYTHON:-python3}" - "$root/example" "$lib/example.zip" <<'PY'
from pathlib import Path
import sys, zipfile
root = Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2], "x") as archive:
    for name in ("README.md", "package.blood", "src/catalog.blood", "src/main.blood",
                 "src/math.blood", "tests/bloide_tests.blood"):
        entry = zipfile.ZipInfo(name)
        entry.external_attr = 0o100644 << 16
        archive.writestr(entry, (root / name).read_bytes(), zipfile.ZIP_DEFLATED)
PY
node "$root/desktop/art.mjs" "$lib"
node "$root/desktop/secrets.mjs" "$lib"
bash "$root/desktop/voices.sh" "$lib"
bash "$root/desktop/films.sh" "$lib/films"
python3 "$root/desktop/films.py" "$lib/films"
python3 "$root/desktop/film-art.py" "$lib/films"
# Debian FreeType rejects these two webfont containers. Unpack the original
# faces once, keeping the desktop free of font conversion dependencies.
for face in openmono-kinky-400 openmono-kinky-400i; do
    "${BLOIDE_PYTHON:-python3}" -m fontTools.ttLib.woff2 decompress -q \
        "$root/browser/host/fonts/$face.woff2" -o "$lib/$face.ttf"
done
# Freeze Inter at the weights used in Pages. The native text API takes
# regular font files and does not expose variable font axes.
inter="$root/browser/host/node_modules/@fontsource-variable/inter"
cp "$inter/LICENSE" "$notices/Inter.txt"
cp "$root/browser/host/fonts/anton-OFL.txt" "$notices/Anton-OFL.txt"
"${BLOIDE_PYTHON:-python3}" - "$lib" "$inter/files/inter-latin-wght-normal.woff2" "$root/browser/host/fonts/anton.woff2" <<'PY'
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from pathlib import Path
import sys
lib, inter, anton = sys.argv[1:]
for weight in [400, 600]:
    face = instantiateVariableFont(TTFont(inter), {"wght": weight})
    face.flavor = None
    face.save(Path(lib) / f"inter-{weight}.ttf")
face = TTFont(anton)
face.flavor = None
face.save(Path(lib) / "anton.ttf")
PY
cp "$root/desktop/README.md" "$app/"
cp -R "$root/desktop/extensions" "$app/"
node "$root/desktop/hover-index.mjs" "$lib/hover.idx"
mkdir -p "$notices/blood-catalogue"
cp "$root/browser/catalogue/"{LICENSE,THIRD-PARTY-NOTICES.md,UNICODE-LICENSE.txt} "$notices/blood-catalogue/"
cp "$root"/{terminal/BLOOD-LICENSE.txt,BLOOD-NOTICES.txt,UNICODE-LICENSE.txt,desktop/WGPU-LICENSE.txt,desktop/linux-runtime.lock,desktop/linux-audio.lock} "$notices/"

# Only extract data from signed-index Debian 13 packages. The lock lists each
# binary's SHA-256, download URL and corresponding Debian source archive.
while read -r sha url source; do
    file="$cache/${url##*/}"
    if [[ ! -f $file ]]; then
        curl -fsSL --retry 3 "$url" -o "$file.part"
        mv "$file.part" "$file"
    fi
    printf '%s  %s\n' "$sha" "$file" | sha256sum --quiet -c -
    dpkg-deb -x "$file" "$tmp/sysroot"
done < <(cat "$notices/linux-runtime.lock" "$notices/linux-audio.lock")
share=$tmp/sysroot/usr/share
cp -R "$share/common-licenses" "$notices/"
for f in "$share"/doc/*/copyright; do
    pkg=${f%/copyright}
    cp "$f" "$notices/${pkg##*/}.txt"
done
cp -R "$share"/X11/{xkb,locale} "$lib/"
mkdir "$lib/mesa"
drivers=(intel intel_hasvk radeon nouveau virtio lvp)
for driver in "${drivers[@]}"; do
    cp "$share/vulkan/icd.d/${driver}_icd.json" "$lib/mesa/"
done
mkdir "$lib/fonts"
cp "$share"/fonts/truetype/dejavu/DejaVuSans{,Mono}{,-Bold}.ttf "$lib/fonts/"
cp "$share/fonts/truetype/liberation/LiberationSerif-BoldItalic.ttf" "$lib/liberation-curse.ttf"
cp "$share/fonts/truetype/liberation/LiberationSerif-Italic.ttf" "$lib/liberation-caption.ttf"
cp "$share/fonts/truetype/liberation/LiberationSerif-Regular.ttf" "$lib/liberation-serif.ttf"
cat > "$lib/fonts.conf" <<'FONTS'
<?xml version="1.0"?>
<fontconfig>
  <dir prefix="relative">fonts</dir>
  <cachedir prefix="xdg">fontconfig</cachedir>
  <alias><family>monospace</family><prefer><family>DejaVu Sans Mono</family></prefer></alias>
  <alias><family>sans-serif</family><prefer><family>DejaVu Sans</family></prefer></alias>
</fontconfig>
FONTS

# Bundle a matching private ELF loader and libc, plus the dynamically opened
# Vulkan / Wayland libraries. Resolve every remaining DT_NEEDED from the lock.
libs=$tmp/sysroot/usr/lib/x86_64-linux-gnu
queue=(bloide compiler-worker libwgpu_native.so ld-linux-x86-64.so.2 libvulkan.so.1 libwayland-egl.so.1 libEGL.so.1
       libwayland-cursor.so.0 libwayland-server.so.0
       librt.so.1 libmvec.so.1 libresolv.so.2 libnss_dns.so.2 libnss_files.so.2 libutil.so.1)
declare -A seen
copy_closure() {
    local dest=$1 name dep i
    shift
    local -a pending=("$@")
    for ((i=0; i<${#pending[@]}; i++)); do
        name=${pending[i]}
        [[ -z ${seen[$name]:-} ]] || continue
        seen[$name]=1
        [[ -f $dest/$name ]] || cp -L "$libs/$name" "$dest/"
        while read -r dep; do pending+=("$dep"); done < <(
            readelf -d "$dest/$name" | sed -n 's/^.*(NEEDED).*\[\([^]]*\)\].*$/\1/p'
        )
    done
}
copy_closure "$lib" "${queue[@]}"
# The audio client is opened on demand. Build its closure independently
# so removing audio does not leave missing dependencies in the Mesa tree.
(
    mkdir "$lib/audio"
    cp -L "$libs"/pulseaudio/libpulsecommon-*.so "$lib/audio/"
    copy_closure "$lib/audio" libpulse-simple.so.0
)
# Shared loader dependencies stay in the top-level runtime. Keep Mesa and
# its C++ and LLVM dependencies out of the system driver's search path.
for driver in "${drivers[@]}"; do
    copy_closure "$lib/mesa" "libvulkan_${driver}.so"
done
# Keep the optional decoder and its C++ runtime outside the driver path.
cp -L "$libs"/libopenh264.so.8 "$lib/films/"
cp -L "$libs"/libstdc++.so.6 "$lib/films/"
"${CC:-cc}" -std=c11 -O3 -fPIC -shared -I"$tmp/sysroot/usr/include" "$root/desktop/codec.c" \
    -L"$libs" -lopenh264 -Wl,--disable-new-dtags,-rpath,'$ORIGIN' -o "$lib/films/decoder.so"
chmod 755 "$lib/ld-linux-x86-64.so.2" "$lib/bloide"
cp "$root/desktop/linux-launcher.sh" "$app/bloide"
chmod 755 "$app/bloide"
(
    cd "$lib"
    env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path . --list ./bloide > ../links.tmp
    env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path . --list ./compiler-worker >> ../links.tmp
    env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path .:audio --list ./audio/libpulse-simple.so.0 >> ../links.tmp
    env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path .:films --list ./films/decoder.so >> ../links.tmp
    for driver in "${drivers[@]}"; do
        env -i ./ld-linux-x86-64.so.2 --inhibit-cache --library-path .:mesa --list "./mesa/libvulkan_${driver}.so" >> ../links.tmp
    done
    # The decoder's $ORIGIN rpath appears as an absolute local path.
    if grep '=> /' ../links.tmp | grep -vF -e "=> $PWD/./films/" -e "=> $PWD/films/"; then
        echo 'Unbundled dependency' >&2
        exit 1
    fi
    rm ../links.tmp
)
tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -C "$tmp" -cf - Bloide-v10 |
    gzip -n > "$tmp/package.tar.gz"
mv "$tmp/package.tar.gz" "$out"
sha256sum "$out"
