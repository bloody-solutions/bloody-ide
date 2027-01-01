#!/usr/bin/env python3
"""Bake the web Countess's Canvas layers into straight RGBA8 for native playback."""

import base64
import os
import sys
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright


HOST = Path(__file__).resolve().parents[1] / 'browser' / 'host'
# Expose the private drawing functions to this build only. Import the original
# code unchanged so the desktop follows updates to the web illustrations.
EXPORTS = {
    'film.js': 'export { poses, blight };',
    'horns.js': 'export { bone };',
    'fangs.js': 'export { teeth };',
}


def serve(route):
    """Serve only local modules and WebP assets. No HTTP server or network."""
    name = urlparse(route.request.url).path[1:]
    if not name:
        route.fulfill(content_type='text/html', body='<!doctype html>')
    elif name == 'title.woff2':
        route.fulfill(content_type='font/woff2', path=HOST / 'node_modules/@fontsource/unifrakturcook/files/unifrakturcook-latin-700-normal.woff2')
    elif name in EXPORTS:
        code = (HOST / name).read_text(encoding='utf-8')
        route.fulfill(content_type='text/javascript', body=code + '\n' + EXPORTS[name])
    elif name.endswith('.webp') and HOST in (HOST / name).resolve().parents:
        if route.request.resource_type == 'script':
            route.fulfill(content_type='text/javascript', body='export default import.meta.url + "?image"')
        else:
            route.fulfill(content_type='image/webp', path=HOST / name)
    else:
        route.abort()


DRAW = """
async () => {
    const {poses, blight} = await import('./film.js');
    const horns = await import('./horns.js');
    const {teeth} = await import('./fangs.js');
    horns.prepareHorns();
    await horns.bone.decode();

    function sprite(w, h, draw) {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        draw(ctx);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        if (!pixels.some((x, i) => i % 4 === 3 && x)) throw Error('Empty sprite');
        let bytes = '';
        for (let i = 0; i < pixels.length; i += 32768) {
            bytes += String.fromCharCode(...pixels.subarray(i, i + 32768));
        }
        return bytes;
    }

    // Bake the blackletter wordmark with the gradient from gothic.css.
    const font = await new FontFace('BloideTitle', 'url(./title.woff2)').load();
    document.fonts.add(font);
    await save('title', btoa(sprite(536, 230, ctx => {
        ctx.font = '200px BloideTitle';
        ctx.textAlign = 'center';
        const colour = ctx.createLinearGradient(0,0,0,230);
        for (const [stop, ink] of [[.08,'#ffdcc3'],[.33,'#ff6472'],[.59,'#ff183f'],[.89,'#980221']]) {
            colour.addColorStop(stop,ink);
        }
        ctx.fillStyle = colour;
        ctx.filter = 'drop-shadow(0 7px 0 #350411) drop-shadow(0 0 32px #8f00136b)';
        const metrics = ctx.measureText('Bloide');
        ctx.fillText('Bloide',268,115+(metrics.fontBoundingBoxAscent-metrics.fontBoundingBoxDescent)/2);
    })));

    // Frame order is row-major in each source sheet. The native clock
    // selects 7 through 0 and back, just like showOpening() in film.js.
    for (const [i, [src]] of poses.entries()) {
        const image = new Image();
        image.src = src;
        await image.decode();
        const w = image.naturalWidth / 4, h = image.naturalHeight / 2;
        let strip = '';
        for (let j = 0; j < 8; j++) {
            strip += sprite(392, 326, ctx => {
                ctx.drawImage(image, j % 4 * w, Math.floor(j/4) * h, w, h, 0, 0, 392, 326);
            });
        }
        await save('entry-' + i, btoa(strip));
    }
    for (let level = 1; level <= 5; level++) {
        const layer = sprite(160, 160, ctx => {
            ctx.imageSmoothingQuality = 'medium';
            ctx.drawImage(blight(level, false), 0, 0, 160, 160);
        });
        await save('blight-' + level, btoa(layer));
    }
    for (let rage = 11; rage <= 19; rage++) {
        const progress = (rage - 10) / 10;
        const crown = sprite(260, 180, ctx => {
            ctx.translate(130, 150);
            horns.drawHorns(ctx, progress);
        });
        await save('crown-' + rage, btoa(crown));
        let strip = '';
        for (let opening = 3; opening <= 21; opening++) {
            strip += sprite(80, 40, ctx => {
                ctx.translate(40, 4);
                teeth(ctx, progress, opening);
            });
        }
        await save('teeth-' + rage, btoa(strip));
    }
    return poses.map(([, names]) => names);
}
"""


def main(output):
    output.mkdir(parents=True, exist_ok=True)

    def save(name, encoded):
        (output / (name + '.rgba')).write_bytes(base64.b64decode(encoded, validate=True))

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('BLOIDE_CHROMIUM'))
        page = browser.new_page()
        page.route('**/*', serve)
        page.expose_function('save', save)
        page.goto('https://films.invalid/')
        aliases = page.evaluate(DRAW)
        browser.close()
    (output / 'entry-map.txt').write_text('\n'.join(aliases) + '\n', encoding='ascii')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('Usage: python3 film-art.py OUTPUT_DIRECTORY')
    main(Path(sys.argv[1]))
