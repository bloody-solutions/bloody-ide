// Fixed size inlays for the title, menu dividers and activity bar.
function enamel(w, h, content) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="none">${content}</svg>`;
  return 'url("data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64') + '")';
}
const jewel = (x, y, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})">
  <path d="M0-6 4 0 0 6 -4 0Z" fill="#62061f" stroke="#b88a65"/>
  <path d="M0-5 0 2 -3 0Z" fill="#ff6570"/><path d="M0-5 3 0 0 2Z" fill="#eb002b"/>
  <path d="M-3 0 0 2 0 5Z" fill="#ab0925"/></g>`;
const divider = enamel(
  176,
  14,
  `
  <path stroke="#633941" d="M0 7h176"/><path fill="#996e52" d="M30 7l39-1 6-2 8 3-8 3-6-2zm116 0-39-1-6-2-8 3 8 3 6-2Z"/>
  <path fill="#e1bf8b" d="M73 7l3-1 4 1-4 1zm30 0-3-1-4 1 4 1z"/>${jewel(88, 7, 0.83)}`,
);
// A pair of tapering wrought wings, mirrored in CSS around the wordmark.
const wing = enamel(
  139,
  42,
  `
  <path d="M135 21H8M119 21Q100 19 96 10Q91 0 85 5Q79 11 89 12Q86 5 92 10L97 18H68L62 13H40L33 18" stroke="#93634c"/>
  <path d="M129 21L109 15L99 4L120 12L136 12L133 17ZM4 21l31-5-7 5 7 5zm33 0 23-5 15 5-15 5zm78 2-23 4-9 12-1-10-19 2 12-7" fill="#9b6549"/>
  <path d="M22 21l38-1L70 21l-10 1zm110-7-8 4-11-3-9-8 17 7z" fill="#efd29e"/>
  <path d="M123 21L109 26Q103 28 99 35Q95 40 92 36Q89 32 95 31M45 25L52 29L45 31L28 30L15 34" stroke="#7e4544"/>
  ${jewel(123, 21, 1.3)}${jewel(58, 21, 0.56)}`,
);
// A small ceremonial sword divides the two groups without moving any hit target.
const blade = enamel(
  40,
  196,
  `
  <path d="M20 3L24 13L22 18L23 24L21 37H19L17 24L18 18L16 13Z" fill="#7e5454"/>
  <path d="M18 16l4-2m-4 7 4-2m-4 7 4-2m-4 7 4-2" stroke="#d8ae73"/>
  <path d="M20 31l9 8 5-4 3-8 2 13-7 6-9-3-3 8-3-8-9 3-7-6 2-13 3 8 5 4z" fill="#7d544b" stroke="#ba8c64"/>
  <path d="M6 38l4 4 10-5 10 5 4-4M20 48V157" stroke="#e4c698"/>
  <path d="M15 46l5 4 5-4-2 108-3 21-3-21z" fill="#614353"/>
  <path d="M15 46l5 4v125l-3-21z" fill="#bda29b"/>
  <path d="M20 56l2 15-2 67-2-67z" fill="#801126"/>
  ${jewel(20, 40, 1.2)}${jewel(20, 186, 0.7)}`,
);
const shrine = enamel(
  42,
  46,
  `
  <path d="M21 1 32 5 32 8 40 8 40 39 34 39 31 43H11L8 39H2V8h8V5Z" fill="#280914" stroke="#98574b"/>
  <path d="M5 38V12L21 4 37 12V38M6 40H36" stroke="#542231"/>
  <path d="M2 14V8h7M33 8h7v6M2 34v5h6M34 39h6v-5" stroke="#e0b174"/>
  ${jewel(21, 5, 0.58)}${jewel(21, 41, 0.58)}`,
);
// The outer wing trails the wrist on the upstroke. Mirror each pose and
// pack the eight silhouettes into a single strip at build time.
const poses = [
  'M2 4Q13 -21 20 -24L34 -36Q30 -24 33 -13Q26 -16 25 -6Q16 -9 14 2Q9 0 3 10Z',
  'M2 3Q13 -15 26 -18L45 -24Q38 -15 38 -7Q30 -11 29 -2Q20 -6 16 4Q10 1 3 10Z',
  'M2 3Q15 -11 29 -10L49 -7Q42 -3 39 5Q33 -1 28 6Q22 0 16 7Q11 3 3 10Z',
  'M2 1Q18 -6 28 3L45 22Q35 16 32 19Q28 11 22 15Q19 8 13 12Q10 6 3 10Z',
  'M2 0Q15 0 22 11L30 35Q24 27 19 29Q20 21 14 21Q14 15 9 16L3 9Z',
  'M2 0Q13 -4 22 6L34 30Q26 23 22 25Q21 17 16 18Q15 12 10 14L3 10Z',
  'M2 2Q17 -14 27 -6L44 9Q34 7 31 13Q26 6 22 11Q16 5 13 10L3 10Z',
  'M2 3Q14 -19 24 -19L42 -19Q35 -13 35 -5Q27 -10 26 0Q19 -4 15 5Q10 2 3 10Z',
];
const bat = enamel(
  100,
  80 * poses.length,
  poses.map((d, i) => `<g transform="translate(50 ${40 + i * 80})" fill="#06020a">
    <path d="${d}"/><path d="${d}" transform="scale(-1 1)"/>
    <path d="M-5 -7L-1 -3H1L5 -7L4 0Q9 6 0 14Q-9 6 -4 0Z"/></g>`).join(''),
);
export const gothic = { divider, wing, blade, shrine, bat };
