// The two sides of the headdress, hair and cape share a centreline. The
// lower lip and jaw move independently of the upper teeth during the laugh.
const pair = (side) => side + '<g transform="scale(-1 1)">' + side + '</g>';
export const countess = `<svg class="vampire" aria-hidden="true" viewBox="-145 0 290 232">
  <defs>
    <linearGradient id="veil" x2="0" y2="1">
      <stop stop-color="#1b081e"/><stop offset=".6" stop-color="#080311"/><stop offset="1" stop-color="#010002"/>
    </linearGradient>
    <linearGradient id="ivory" x2=".95" y2=".32">
      <stop stop-color="#730e38"/><stop offset=".34" stop-color="#f8b4b1"/>
      <stop offset=".58" stop-color="#ffdfc9"/><stop offset=".9" stop-color="#ac5271"/><stop offset="1" stop-color="#4b0d32"/>
    </linearGradient>
    <linearGradient id="velvet" x2=".25" y2=".94">
      <stop stop-color="#ff1839"/><stop offset=".43" stop-color="#8f002d"/><stop offset="1" stop-color="#1e0619"/>
    </linearGradient>
    <radialGradient id="aura">
      <stop stop-color="#ff1d38"/><stop offset=".57" stop-color="#d6002c" stop-opacity=".8"/>
      <stop offset="1" stop-color="#4d0004" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <ellipse rx="144" ry="113" cy="111" fill="url(#aura)"/>
  ${pair(`
    <path d="M0 72 Q32 33 60 71 Q86 98 133 81 L110 116 L122 111 Q87 148 97 158 L141 199 L137 230 H0Z" fill="url(#veil)"/>
    <path d="M27 93 Q87 123 126 86 Q92 119 89 136 Q79 161 17 197Z" fill="url(#velvet)"/>
    <path d="M39 106 L108 101 L50 133 L83 126 L38 162 L62 154 L13 207Z" fill="#27051f"/>
    <path d="M58 67 Q86 96 133 81 L115 98 L125 86 Q85 99 58 67 M26 197 L92 152 L115 174 L91 160Z" fill="#fb3852"/>
    <path d="M18 200 L95 167 L123 191 L89 172Z M39 202 L115 190 L131 201 L109 196Z" fill="#520f30"/>
    <path d="M25 153 Q86 176 78 71 Q98 107 85 146 Q76 179 25 153" fill="#100413"/>
    <path d="M29 179 Q61 206 103 181 M26 188 Q53 214 87 198" fill="none" stroke="#b8775f" stroke-width="1.5" stroke-dasharray="2 2"/>
    <path d="M91 177 L95 182 L91 191 L87 182Z" fill="#e1a56d"/>
  `)}
  <path d="M-19 116 H19 L22 160 L50 177 L0 207 L-50 177 L-22 160Z" fill="url(#ivory)"/>
  <path d="M-18 126 H18 L21 149 L-9 169 L-20 157Z" fill="#490629"/>
  <path d="M-24 154 Q0 165 24 154 L31 166 L0 185 L-31 166Z M-64 171 L0 197 L64 171 L48 232 H-48Z" fill="#100412"/>
  <path d="M0 154 L12 167 L0 187 L-12 167Z" fill="#dc966d"/>
  <path d="M0 157 L9 167 L0 184 L-9 167Z" fill="#ac0024"/>
  <path d="M0 157 L-6 166 L0 177 L6 166Z" fill="#fc193c"/>
  <path d="M0 157 V169 L-6 166Z" fill="#fff5c3"/>
  <g class="countess-head">
    <path d="M-59 83 Q-72 21 -10 19 Q0 13 10 19 Q72 21 59 83 L48 144 L0 152 L-48 144Z" fill="url(#veil)"/>
    ${pair(`
      <path d="M36 91 L72 70 Q60 111 42 110Z" fill="url(#ivory)"/>
      <path d="M38 96 L66 77 L53 96 L49 95 L50 105 L43 107Z" fill="#761636"/>
      <path d="M49 105 L54 111 L49 128 L44 111Z" fill="#d89162"/>
      <path d="M49 108 L52 111 L49 123 L46 111Z" fill="#ff1635"/>
      <path d="M49 107 L49 118 L46 111Z" fill="#fff2b0"/>
    `)}
    <path d="M0 36 Q-51 26 -41 95 L-35 111 L-30 129 L-11 147 Q0 156 11 147 L30 129 L35 111 L41 95 Q51 26 0 36" fill="url(#ivory)"/>
    ${pair(`
      <path d="M41 78 L37 104 L20 112 L30 112 L26 128 L36 108Z" fill="#9e3253"/>
      <path d="M38 96 L30 103 L14 104 L31 99Z" fill="#e27378"/>
      <path d="M10 80 L33 70 L39 83 L29 82 L8 96Z" fill="#832c46"/>
      <path d="M6 88 Q20 70 42 80 L49 76 L42 84 Q31 104 8 95 L4 91 L15 92Z" fill="#100412"/>
      <path d="M7 93 Q18 81 37 84 Q23 98 7 93Z" fill="#ff1234"/>
      <path d="M11 92 Q21 85 30 85 Q23 96 11 92Z" fill="#ffb747"/>
      <path d="M23 85 L20 94 L19 86Z" fill="#34011c"/>
      <path d="M23 86 L27 85 L24 89Z" fill="#ffffec"/>
      <path d="M3 81 Q19 70 26 67 L38 69 Q24 70 9 81 L6 84Z" fill="#21061d"/>
      <path d="M30 96 L29 101 L27 97Z M37 91 L36 96 L34 93Z" fill="#330223"/>
    `)}
    <path d="M0 87 L-6 106 L0 110 L5 107 L0 106Z" fill="#a24a5d"/>
    <path d="M-7 107 L-1 110 L-4 110Z M2 110 L8 107 L6 110Z" fill="#39001a"/>
    <path d="M2 96 L1 105 L5 105Z" fill="#fff0d7"/>
    <g class="jaw">
      <path d="M-24 114 Q-12 120 0 119 Q12 120 24 114 Q16 142 0 142 Q-16 142 -24 114Z" fill="#a00023"/>
      <path d="M-23 114 Q0 121 23 114 Q13 138 0 138 Q-13 138 -23 114Z" fill="#190018"/>
      <path d="M-12 133 Q0 126 12 133 Q1 141 -12 133" fill="#ee2646"/>
      <path d="M-4 139 L6 138 L0 141Z" fill="#ffa4a6"/>
    </g>
    <path d="M-23 114 Q-16 118 -5 115 L0 117 L5 115 Q16 118 23 114 Q0 130 -23 114Z" fill="#bf0031"/>
    <path d="M-21 116 Q0 123 21 116 L13 122 L11 132 L7 123 L0 124 L-7 123 L-11 132 L-13 122Z" fill="#fff4e3"/>
    <path d="M11 128 L12 135 L10 134Z M10 136 L11 140 L9 140Z" fill="#fe0a29"/>
    ${pair(`
      <path d="M0 43 Q10 26 34 39 Q61 62 47 102 Q37 137 59 159 Q42 155 38 139 Q43 165 73 164 Q48 183 32 149 Q22 130 40 95 Q49 58 0 43Z" fill="url(#veil)"/>
      <path d="M19 48 Q57 57 37 103 Q17 161 66 166 Q38 169 32 153 Q22 129 36 102 Q52 64 19 48Z" fill="#640e42"/>
      <path d="M40 107 Q33 130 51 142 Q72 155 77 124 Q86 167 60 166 Q30 160 40 107" fill="#130318"/>
      <path d="M25 22 Q66 28 59 81 Q68 31 39 22 Q64 24 66 66 Q65 21 25 22 M45 141 Q73 181 78 127 Q81 172 53 158Z" fill="#cd1640"/>
      <path d="M2 35 L20 24 L43 33 L55 49 L41 39 L47 49 L29 39Z" fill="#491135"/>
      <path d="M39 57 Q18 34 0 51 L0 60 L21 49Z" fill="#260320"/>
      <path d="M0 52 L17 35 L19 42 L36 29 L30 42 L47 36 L36 53 L20 48 L0 65Z" fill="#42132a" stroke="#d98b60" stroke-width="1.2"/>
      <path d="M7 53 L31 43 L20 45 L37 35 L18 41Z" fill="#ec1c46"/>
    `)}
    <path d="M-12 48 L0 16 L12 48 L0 68Z" fill="#29061f" stroke="#ffc28c" stroke-width="1.5"/>
    <path d="M0 27 L8 47 L0 62 L-8 47Z" fill="#ed0034"/>
    <path d="M0 27 V47 H-8Z" fill="#ffae88"/>
    <path d="M0 47 H8 L0 62Z" fill="#7f002b"/>
    <path d="M0 36 L1 43 L7 45 L1 46 L0 53 L-1 46 L-7 45 L-1 43Z" fill="#fff5cb"/>
  </g>
</svg>`;
