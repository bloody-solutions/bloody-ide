#!/usr/bin/env bash
# Package exactly the Countess performances used by the hosted web app.
# A sparse checkout can supply the same clips in BLOIDE_FILM_CACHE.
set -euo pipefail
export LC_ALL=C
here=$(cd "$(dirname "$0")" && pwd)
source_dir=${BLOIDE_FILM_CACHE:-"$here/../browser/host/countess"}
output=${1:?expected a film directory}
mkdir -p "$output"
while read -r hash file; do
    [[ $hash =~ ^[0-9a-f]{64}$ && $file =~ ^[a-z0-9-]+\.rgba\.mp4$ ]] || {
        echo 'Invalid Countess film lock entry' >&2
        exit 1
    }
    install -m 644 "$source_dir/$file" "$output/$file"
done < "$here/films.lock"
(cd "$output" && sha256sum --quiet --strict -c "$here/films.lock")
