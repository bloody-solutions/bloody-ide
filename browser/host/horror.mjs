// Fixed SVG textures. Each moving layer is rasterised once so the compositor
// can move a drop without repainting the spatter, header or editor underneath.
function image(svg) {
  return 'url("data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') + '")';
}
const canvas = (width, height, art) =>
  image(
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      height +
      '" viewBox="0 0 ' +
      width +
      ' ' +
      height +
      '" preserveAspectRatio="none">' +
      art +
      '</svg>',
  );
const fluid = `
<defs>
 <linearGradient id="neck" x2="1" y2=".1">
  <stop stop-color="#62000c"/><stop offset=".18" stop-color="#e50026"/><stop offset=".4" stop-color="#a30012"/>
  <stop offset=".8" stop-color="#880019"/><stop offset="1" stop-color="#ed082c"/>
 </linearGradient>
 <radialGradient id="bead" cx=".35" cy=".29" r=".75">
  <stop stop-color="#ff686c"/><stop offset=".18" stop-color="#fd142e"/><stop offset=".55" stop-color="#a90314"/>
  <stop offset=".8" stop-color="#9d0011"/><stop offset="1" stop-color="#ff2444"/>
 </radialGradient>
</defs>`;

const pool = canvas(
  172,
  9,
  `
  <path fill="#840e25" d="M0 0H172L124 1Q115 1 114 4T110 4Q109 2 93 2L58 1Q43 1 37 3Q33 4 25 3Q20 3 19 6T16 6Q15 4 8 4L0 6Z"/>
  <path fill="#cc1230" d="M0 0H79L32 2Q16 1 15 3H0Z"/>
  <path stroke="#e52543" d="M17 5l.5 2m94-4v1"/>
`,
);
const ribbon = canvas(
  16,
  48,
  fluid +
    `
  <path fill="url(#neck)" d="M0 0Q7 0 7 4Q7.8 33 6.7 40C6.5 42 5 42 5 45
    A3 3 0 0 0 11 45C11 42 9.5 42 9.3 40Q8 30 9 4Q9 0 16 0Z"/>
  <ellipse cx="8" cy="44.6" rx="3" ry="3.3" fill="url(#bead)"/>
  <ellipse cx="7" cy="43" rx=".55" ry=".84" fill="#ffb5a8"/>`,
);

export const horror = { pool, ribbon };
