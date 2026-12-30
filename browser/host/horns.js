import atlas from './horns.webp';

// Four individually lit, ridged horn meshes. Each 320px tile shares the
// same root pivot, so the crown can grow without sliding across the hair.
let bone;
export function prepareHorns() {
  if (bone) return;
  bone = new Image();
  bone.src = atlas;
  bone.decode().catch(() => {});
}

// The host aligns the axes with the pupils and supplies the film opacity.
export function drawHorns(ctx, progress) {
  if (!(progress > 0)) return;
  prepareHorns();
  if (!bone.naturalWidth) return;
  const t = Math.min(progress, 1);
  function sprout(sign, x, y, angle, growth, small) {
    if (growth <= 0) return;
    ctx.save();
    ctx.scale(sign, 1);
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.scale(growth, growth);
    ctx.globalAlpha *= Math.min(growth * 5, 1);
    ctx.drawImage(bone, sign > 0 ? 320 : 0, small ? 320 : 0, 320, 320, -32, -132, 160, 160);
    ctx.restore();
  }
  for (const sign of [-1, 1]) {
    sprout(sign, 56, -44, -.53, (t - .36) * 1.53, true);
    sprout(sign, 64, -16, .11, (t - .66) * 2.92, true);
    sprout(sign, 47, -26, -.05, .13 + .85 * t, false);
  }
}
