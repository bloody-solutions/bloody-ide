#!/usr/bin/env bash
# Decode the web app's bundled Countess dialogue and splash once. The
# desktop worker streams mono PCM directly, without a runtime decoder.
set -euo pipefail
export LC_ALL=C
host=$(cd "$(dirname "$0")/../browser/host" && pwd)
dst=${1:?expected a runtime directory}/voices
mkdir -p "$dst"
render() {
    local src=$1 name=$2 filter=${3:-aresample=24000}
    ffmpeg -nostdin -loglevel error -y -i "$src" -map 0:a:0 -vn -ac 1 \
        -af "$filter" -ar 24000 -f s16le "$dst/$name.pcm"
    test -s "$dst/$name.pcm"
}
render "$host/countess.mp3" laugh
for key in visitor code bats; do render "$host/countess-$key.mp3" "$key"; done
for file in "$host"/wrath/*.mp3; do
    key=${file##*/}
    render "$file" "${key%.mp3}"
done
# Same playback rates and gain curve as rupture.js, including pitch.
for level in {0..5}; do
    rate=$((25440 - 960 * level))
    gain=$((69 + 5 * level))
    render "$host/countess-rupture.mp3" "rupture$level" \
        "aresample=24000,asetrate=$rate,aresample=24000,volume=0.$gain"
done
