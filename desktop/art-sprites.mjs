// pixels.mjs emits one unfiltered RGBA8 IDAT for each static sprite.
import { inflateSync } from 'node:zlib';
import { heart } from '../browser/host/heart.mjs';
import { flock } from '../browser/host/flight.mjs';
import { keep } from '../browser/host/keep.mjs';

export async function renderSprites({ sharp, decode, save }) {
  for (const [file, url, w, h] of [
    ['heart', heart.rest, 56, 56],
    ['pulse', heart.beat, 56 * 9, 56],
    ['vial', keep.vial, 11, 14],
    ['castle', keep.fortress, 256, 256],
  ]) {
    const png = decode(url);
    if (png.readUInt32BE(16) !== w || png.readUInt32BE(20) !== h ||
        png.toString('ascii', 37, 41) !== 'IDAT') throw Error('Unexpected artwork format');
    const src = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    const rgba = Buffer.alloc(w * h * 4);
    const stride = w * 4;
    if (src.length !== rgba.length + h) throw Error('Invalid image size');
    for (let y = 0; y < h; ++y) {
      const offset = y * (stride + 1);
      if (src[offset] !== 0) throw Error('Unexpected PNG filter');
      src.copy(rgba, y * stride, offset + 1, offset + 1 + stride);
    }
    if (file === 'pulse') {
      for (let frame = 0; frame < 9; frame++) {
        const part = await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
          .extract({ left: frame * 56, top: 0, width: 56, height: 56 }).raw().toBuffer();
        save('beat-' + frame, await sharp(part, { raw: { width: 56, height: 56, channels: 4 } })
          .resize(74, 74, { kernel: 'nearest' }).raw().toBuffer());
      }
    } else if (file === 'castle') {
      // CSS composites the fortress over black in sRGB. Compensate for
      // linear-light blending per channel to preserve the faint blue shadows.
      const opacity = 0.38;
      const linear = x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      const srgb = x => x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
      for (let x = 0; x < w; x++) {
        const t = (x + .5) / w;
        const gain = t < .3 ? t * .4 / .3 : t < .7 ? .4 + (t - .3) * (8 / 15) / .4 : 1 - (1 - t) / 4.5;
        for (let y = 0; y < h; y++) {
          const at = (y * w + x) * 4;
          const alpha = rgba[at + 3] * opacity / 255;
          if (alpha === 0) continue;
          for (let k = 0; k < 3; k++) {
            const result = rgba[at + k] * gain * alpha / 255;
            rgba[at + k] = Math.round(255 * srgb(linear(result) / alpha));
          }
          rgba[at + 3] = Math.round(255 * alpha);
        }
      }
      save(file, await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
        .resize(768, 768, { kernel: 'nearest' }).raw().toBuffer());
    } else {
      // Match CSS image-rendering: pixelated before the host's linear sampler.
      const size = file === 'heart' ? [74, 74] : [13, 16];
      save(file, await sharp(rgba, { raw: { width: w, height: h, channels: 4 } })
        .resize(...size, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer());
    }
  }

  // flight.mjs emits independent, unfiltered APNG frames. Store both
  // flocks in playback order, preserving the original 14 fps wing cycle.
  {
    const png = decode(flock);
    const frames = [];
    for (let i=8; i+12<=png.length;) {
      const n=png.readUInt32BE(i), tag=png.toString('ascii',i+4,i+8);
      if (tag==='IDAT' || tag==='fdAT') {
        const src=inflateSync(png.subarray(i+(tag==='IDAT'?8:12),i+8+n));
        if (src.length !== 321*80) throw Error('Unexpected flight frame');
        const pixels=Buffer.alloc(80*80*4);
        for (let y=0;y<80;y++) {
          if (src[y*321]!==0) throw Error('Unexpected flight filter');
          src.copy(pixels,y*320,y*321+1,y*321+321);
        }
        frames.push(pixels);
      }
      i+=12+n;
    }
    if (frames.length !== 8) throw Error('Missing bat frames');
    save('flight',Buffer.concat(frames));
  }
}
