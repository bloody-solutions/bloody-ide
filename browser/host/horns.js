import atlas from './horns.webp';

let bone;
export function prepareHorns() {
  if (bone) return;
  bone = new Image();
  bone.src = atlas;
  bone.decode().catch(() => {});
}

// Each horn has its own curvature and root. Fade the base
// through the dark hair instead of drawing a hard edge across the temples.
let pair;
function horns() {
  if (pair) return pair;
  prepareHorns();
  if (!bone.naturalWidth) return;
  const cut = document.createElement('canvas');
  cut.width = 768;
  cut.height = 384;
  const ctx = cut.getContext('2d');
  if (!ctx) return bone;
  ctx.drawImage(bone, 0, 0);
  ctx.globalCompositeOperation = 'destination-in';
  const shadow = ctx.createLinearGradient(0, 244, 0, 360);
  shadow.addColorStop(0, '#000');
  shadow.addColorStop(.38, '#000e');
  shadow.addColorStop(.75, '#0004');
  shadow.addColorStop(1, '#0000');
  ctx.fillStyle = shadow;
  ctx.fillRect(0, 0, 768, 384);
  pair = cut;
  return cut;
}

export function drawHorns(ctx, progress) {
  if (progress <= 0) return;
  const image = horns();
  if (!image) return;
  const growth = Math.min(progress, 1);
  for (const sign of [-1, 1]) {
    const scale = (.15 + .85 * growth) * .282;
    const root = sign < 0 ? 267 : 120;
    ctx.save();
    ctx.translate(64 * sign, -50);
    ctx.rotate(-sign * .035);
    ctx.scale(scale, scale);
    ctx.globalAlpha *= Math.min(1, growth * 6);
    ctx.drawImage(image, sign < 0 ? 0 : 384, 0, 384, 384, -root, -319, 384, 384);
    ctx.restore();
  }
}
