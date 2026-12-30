// Measure the two original canines in eye space. A bright strip alone could
// be skin or lip gloss, so require a dark upper lip above both crowns.
function canine(green, side) {
  let mass = 0, cx = 0, cy = 0;
  for (let x = 11; x <= 24; ++x) {
    const u = x * side;
    for (let y = 65; y <= 77; ++y) {
      const edge = green(u, y) + green(u, y + 1) - green(u, y - 2) - green(u, y - 3);
      if (edge < 150) continue;
      const w = (edge - 150) ** 2;
      mass += w;
      cx += u * w;
      cy += y * w;
    }
  }
  if (mass < 11000) return;
  cx /= mass;
  cy /= mass;
  let length = 0;
  for (let y = 0; y < 21; ++y) {
    let light = 0;
    for (let x = -2; x <= 2; ++x) {
      const value = green(cx + x - y * side * .09, cy + y);
      light += Math.max(0, Math.min(1, (value - 60) / 58));
    }
    length += Math.min(1, light * .51);
    if (y > 1 && light < .26) break;
  }
  return { x: cx, y: cy, length };
}

function spike(ctx, x, y, width, length, bend, shade, blood) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(width, length);
  const tooth = new Path2D();
  tooth.moveTo(-.5, 0);
  // A chipped outer edge leads into a curved enamel tip.
  tooth.quadraticCurveTo(-.5, .26, bend * .32 - .36, .51);
  tooth.lineTo(bend * .53 - .19, .58);
  tooth.lineTo(bend * .61 - .225, .69);
  tooth.quadraticCurveTo(bend - .09, .96, bend, 1);
  tooth.lineTo(bend * .7 + .13, .77);
  tooth.quadraticCurveTo(.47, .44, .5, 0);
  tooth.quadraticCurveTo(0, -.048, -.5, 0);
  tooth.closePath();
  ctx.fillStyle = '#100109ab';
  ctx.translate(.11, .047);
  ctx.fill(tooth);
  ctx.translate(-.11, -.047);
  ctx.clip(tooth);
  // Pale enamel, a thin streak of reflected light, dark gum shadows.
  const bone = ctx.createLinearGradient(-.5, 0, .5, -bend * (width / length) ** 2);
  bone.addColorStop(0, '#553343');
  bone.addColorStop(.21, '#b18e96');
  bone.addColorStop(.34, '#fff4f1');
  bone.addColorStop(.43, '#f3dee0');
  bone.addColorStop(.56, '#dac1c7');
  bone.addColorStop(.74, '#896769');
  bone.addColorStop(1, '#3a1924');
  ctx.fillStyle = bone;
  ctx.fill(tooth);
  const stain = ctx.createLinearGradient(0, 0, 0, 1);
  stain.addColorStop(0, '#31061599');
  stain.addColorStop(.2, '#4d102140');
  stain.addColorStop(.42, '#43001000');
  stain.addColorStop(.79, 'rgba(125,2,20,' + blood * .73 + ')');
  stain.addColorStop(1, 'rgba(65,0,9,' + blood + ')');
  ctx.fillStyle = stain;
  ctx.fill(tooth);
  ctx.fillStyle = 'rgba(30,8,20,' + shade + ')';
  ctx.fill(tooth);
  if (blood > .15) {
    ctx.fillStyle = 'rgba(95,0,17,' + blood * .74 + ')';
    ctx.beginPath();
    ctx.moveTo(-.45, .29);
    ctx.quadraticCurveTo(bend, .58, bend + .02, 1);
    ctx.lineTo(-.45, 1);
    ctx.fill();
  }
  ctx.restore();
}

// Called after the skin grade with the eye pose already on the context.
// Interpolate rather than snapping to pixels as her head tilts.
export function drawIncisors(ctx, progress, pixels) {
  if (progress <= 0) return;
  const { a, b, c, d, e, f } = ctx.getTransform();
  const stride = ctx.canvas.width * 4;
  function green(x, y) {
    const u = a * x + c * y + e, v = b * x + d * y + f;
    const i = Math.floor(u), j = Math.floor(v);
    const p = 4 * i + stride * j + 1;
    const dx = u - i, dy = v - j;
    const top = pixels[p] * (1 - dx) + pixels[p + 4] * dx;
    const bottom = pixels[p + stride] * (1 - dx) + pixels[p + stride + 4] * dx;
    return top * (1 - dy) + bottom * dy;
  }
  const l = canine(green, -1), r = canine(green, 1);
  if (!l || !r || Math.abs(l.y - r.y) > 5 || r.x - l.x < 29 || r.x - l.x > 42) return;
  const opening = Math.min(l.length, r.length);
  if (opening <= 2) return;
  ctx.save();
  ctx.translate((l.x + r.x) / 2, (l.y + r.y) / 2);
  ctx.rotate(Math.atan2(r.y - l.y, r.x - l.x));
  ctx.scale((r.x - l.x) / 36, 1);
  teeth(ctx, progress, opening);
  ctx.restore();
}

// The offline mouth is four 168 x 132 poses. The first two have no visible
// teeth. Use the same enamel on the other two, anchored to their gum lines.
export function speechTeeth(progress) {
  const tiles = document.createElement('canvas');
  tiles.width = 672;
  tiles.height = 132;
  const ctx = tiles.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1.86, .08, -.08, 1.86, 424, 48);
  teeth(ctx, progress, 9);
  ctx.setTransform(1.82, .09, -.09, 1.82, 588, 38);
  teeth(ctx, progress, 20);
  return tiles.toDataURL();
}

function teeth(ctx, progress, opening) {
  const open = Math.min(1, (opening - 2) / 5);
  ctx.save();
  // Only modify the incisors. Both original canines stay outside this
  // drawing region, even at full strength and with the jaw fully open.
  const interior = new Path2D();
  interior.rect(-13, 0, 26, opening);
  ctx.clip(interior);
  ctx.globalAlpha *= open * Math.min(1, progress * 1.65);
  const height = Math.min(13.5, opening - 1);
  const long = Math.min(height, 3 + progress * height * .78);
  const short = Math.min(height, 3 + progress * height * .49);
  const blood = progress ** 1.4;
  // Irregular roots and lengths break up the silhouette. The last two
  // incisors erupt later than the four nearest the canines.
  spike(ctx, -10.6, .3, 4.65, long * .94, .37, .22, blood * .96);
  spike(ctx, 10.4, .45, 4.55, long * .82, -.25, .31, blood * .4);
  spike(ctx, -6.1, 1.1, 4.75, short * .84, -.14, .28, blood * .5);
  spike(ctx, 6, .9, 4.45, short * 1.13, -.28, .2, blood * .76);
  if (progress > .25) {
    ctx.globalAlpha *= Math.min(1, (progress - .25) * 2.5);
    spike(ctx, -1.95, .6, 4.4, short * 1.16, -.28, .24, blood * .83);
    spike(ctx, 2.16, .66, 4.3, short * .72, .12, .33, blood * .58);
  }
  ctx.restore();
}
