// The text the game draws into its own picture: XDrawPort::XDrawText 0x00414CF0 and its font. The original's text is GDI's (DrawTextA into the port's 8-bit DIB, fonts by CreateFontA). Exact here: the
// font asked for, the text after the cut, the rect it is drawn at and clipped to, the colour index.
// PORT: WIDTHS / CELL are GDI's numbers measured on Windows 11; the glyph pixels are the painter's.
//
// The outside piece is one function, painter(port, call): port {W, H, img} (palette indices), call
// {text, rect, color, bg, format, font: {face, height, weight, italic, size}}. null (the default): nothing is
// drawn, so the tests' pictures hold no glyphs and do not depend on a browser's fonts; they compare the calls
// (`texts`). A page installs its own: setPainter(canvasPainter()).

// 0x00414A93..0x00414AD1: [height, face] by size
export const FONTS = [[12, 'SmallFonts'], [10, 'MS Sans Serif'], [15, 'MS Sans Serif'], [28, 'Times New Roman']];
const DT_CENTER = 1, DT_RIGHT = 2;
const TRANSPARENT = -1;
const WHITE = 0xF5;                     // every caller's colour but the banner's
// per size: [cell height, ascent, descent]
export const CELL = [[12, 10, 2], [13, 11, 2], [13, 11, 2], [26, 21, 5]];
// per size: the width of each character code (cp1252; codes under 32: 0, not in names)
const W1 = [
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  4, 4, 6, 8, 7, 9, 7, 3, 4, 4, 5, 7, 4, 4, 4, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 4, 4, 7, 7, 7, 7,
  12, 8, 8, 8, 9, 8, 7, 9, 9, 4, 6, 8, 7, 10, 9, 9, 8, 9, 9, 8, 8, 9, 8, 12, 8, 8, 8, 4, 6, 4, 7, 7,
  4, 7, 7, 7, 7, 7, 4, 7, 7, 3, 3, 7, 3, 9, 7, 7, 7, 7, 4, 6, 4, 7, 7, 9, 6, 6, 6, 5, 3, 5, 8, 4,
  7, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0, 4, 0, 0, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 0, 4, 4,
  4, 4, 7, 7, 7, 7, 3, 7, 4, 10, 5, 7, 7, 4, 9, 7, 5, 7, 4, 4, 4, 7, 7, 4, 4, 4, 5, 7, 9, 9, 9, 7,
  8, 8, 8, 8, 8, 8, 11, 8, 8, 8, 8, 8, 4, 4, 4, 4, 9, 9, 9, 9, 9, 9, 9, 7, 9, 9, 9, 9, 9, 8, 8, 7,
  7, 7, 7, 7, 7, 7, 11, 7, 7, 7, 7, 7, 3, 5, 5, 5, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 6, 7, 6,
];
export const WIDTHS = [
  [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    3, 3, 5, 6, 6, 9, 7, 2, 3, 3, 4, 6, 3, 3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 3, 3, 6, 6, 6, 6,
    10, 7, 7, 7, 7, 7, 6, 8, 7, 3, 6, 7, 6, 9, 7, 8, 7, 8, 7, 7, 5, 7, 7, 9, 7, 7, 6, 3, 3, 3, 6, 6,
    3, 6, 6, 6, 6, 6, 3, 6, 6, 3, 4, 6, 3, 9, 6, 6, 6, 6, 4, 6, 3, 6, 7, 9, 6, 5, 5, 4, 3, 4, 6, 8,
    6, 0, 3, 6, 5, 10, 6, 6, 3, 10, 7, 3, 10, 0, 6, 0, 0, 3, 3, 5, 5, 4, 6, 10, 3, 10, 6, 3, 9, 0, 5, 7,
    3, 3, 6, 6, 6, 6, 3, 6, 3, 7, 4, 6, 6, 3, 7, 6, 4, 5, 3, 3, 3, 6, 6, 3, 4, 3, 4, 6, 8, 8, 8, 6,
    7, 7, 7, 7, 7, 7, 10, 7, 7, 7, 7, 7, 3, 3, 3, 3, 7, 7, 8, 8, 8, 8, 8, 6, 8, 7, 7, 7, 7, 7, 7, 6,
    6, 6, 6, 6, 6, 6, 9, 6, 6, 6, 6, 6, 3, 3, 3, 3, 6, 6, 6, 6, 6, 6, 6, 5, 6, 6, 6, 6, 6, 6, 6, 6,
  ],
  W1, W1,
  [
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    6, 7, 13, 12, 12, 25, 20, 7, 8, 8, 12, 14, 6, 8, 6, 7, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 8, 8, 14, 14, 14, 12,
    22, 17, 16, 17, 17, 16, 15, 18, 19, 9, 12, 19, 16, 23, 17, 19, 15, 19, 17, 13, 15, 17, 17, 23, 16, 17, 15, 8, 7, 8, 14, 12,
    8, 12, 13, 11, 13, 11, 7, 12, 13, 7, 8, 13, 7, 19, 13, 12, 13, 13, 11, 9, 8, 13, 11, 17, 12, 12, 9, 9, 6, 9, 12, 19,
    12, 0, 8, 12, 12, 24, 11, 13, 8, 25, 13, 8, 24, 0, 15, 0, 0, 8, 8, 12, 12, 9, 12, 24, 9, 24, 9, 8, 17, 0, 9, 17,
    6, 7, 12, 12, 12, 12, 6, 12, 8, 18, 7, 12, 14, 8, 18, 12, 10, 13, 7, 7, 8, 14, 13, 8, 8, 7, 8, 12, 18, 18, 18, 12,
    17, 17, 17, 17, 17, 17, 24, 17, 16, 16, 16, 16, 9, 9, 9, 9, 17, 17, 19, 19, 19, 19, 19, 14, 19, 17, 17, 17, 17, 17, 15, 13,
    12, 12, 12, 12, 12, 12, 17, 11, 11, 11, 11, 11, 7, 7, 7, 7, 12, 13, 12, 12, 12, 12, 12, 13, 12, 13, 13, 13, 13, 12, 13, 12,
  ],
];
// The tips bar's fonts (BannerSprite, banner.js): flags 0 (weight 400), sizes -12..-24. PORT: measured like
// the others. Per size: the cell, the row of PLAIN: a base-36 digit per character code from 32 on
const PLAIN_CELL = [[13, 11, 2], [13, 11, 2], [13, 11, 2], [13, 11, 2], [16, 13, 3], [17, 13, 4], [17, 13, 4], [19, 15, 4], [20, 16, 4], [21, 16, 5], [22, 17, 5], [23, 18, 5], [23, 18, 5]];
const PLAIN_ROW = [0, 0, 0, 0, 1, 2, 2, 3, 4, 5, 6, 7, 7];
const PLAIN = [
  '33576862334633356666666666336666b7778768835769887887787b77735366366666366226286666353668555424736033333333333030'
  + '033333333333303333666626394663864633366333468886777777a7777733338888888688888776666666a6666624446666666666666565',
  '33577c93445734347777777777337777e999a98aa3787baa9aa99a9d898444774887883873373b7888473779676535947044444444444040'
  + '033444444444404433777737485774874744477344579997999999d9999933339aaaaaa7aaaaa998888888d7888833338788888787777787',
  '45587dc3557835447777777777348887ebaab98ab56b9dbb9ba89bbeab9545684777775773373b777756477b7767378c70576f775f85d090'
  + '0556758f5f65b06b458888385b4785b8685547754547bbb7bbbbbbda99995555cbbbbbb8bbbbbb98777777a7777733338777777887777787',
  '45588dc3558946448888888888349997fbabb99bb56c9ecc9ca99bbfbb9545885787874773483b788856477b7767389c80586g875g95e090'
  + '0556668g5g65b06b458888385c5796c8695557754557ccc7bbbbbbdb99995555bcccccc9cbbbbba8777777b7777733338788888987777787',
  '56799fe4669a5655999999999945aaa8gcccdbadd67dbgddbdcacdchddb656896898986894594e999967599d898939ae90698i9a6ia6g0b0'
  + '0668869i6j76d08d569999387e5aa6e97a556a86656aeee8ddddddgcbbbb6666dddddddadddddda9888888c8888855559999999a99999999',
  '568a9gf4669b5655999999999945bbb8hdcddbbed67dbgdebedbcddiddb6568a68a9a86994494e9aaa68599d998939af90698jaa6jb6h0b0'
  + '077987aj6k86e08d569aaa397e5ab6ea8a656b96666afee8ddddddidbbbb6666edeeeeebedddddb9888888d988886666a9aaaaaaa99999a9',
  '568aahf4779b5756aaaaaaaaaa65bbb9ieddecbee68ebheebedbcddieeb7578a69a9a96996696e9aaa7859af998a3abga07a9kaa6kb7i0b0'
  + '077997ak7k87f08e56aaaa397f5ab7fa8b666b97667afff8eeeeeejdcccc7777eeeeeeebeeeeeeba999999d999996666aaaaaaabaaaaaaba',
  '568bbig477ac5756bbbbbbbbbb65cccajeeefdcff68fciffcfebcffjefc767ab69a9a97aa66a6gabaa786bafa99a3abgb07b9lbb7lb7j0c0'
  + '077997bl7m87f09f56aabb3b7g5bc7gb8c666ca7667bgggaeeeeeejedddd6666gffffffcffffffda999999e999996666babbbbbcbbbbb9b9',
].map((r) => [...Array(32).fill(0), ...[...r].map((c) => parseInt(c, 36))]);
const cDiv2 = (n) => (n < 0 ? (n + 1) >> 1 : n >> 1);   // cdq; sub eax, edx; sar eax, 1

// XDrawPort::GetHFont 0x00414A90
export function getHFont(flags, size) {
  let h, face;
  if (size < 0) { h = -size; face = FONTS[h <= 16 ? 1 : 3][1]; } else [h, face] = FONTS[size];
  return { face, height: h, weight: flags & 1 ? 700 : 400, italic: !!(flags & 2), size };
}

// -> [the width of each code, [cell height, ascent, descent]] (PORT: the measured tables; bold with sizes 0..3
// and plain with -12..-24 only: all the ported callers ask for)
export function metrics(font) {
  const i = font.size, bold = font.weight === 700;
  if (!font.italic && bold && i >= 0) return [WIDTHS[i], CELL[i]];
  if (!font.italic && !bold && i <= -12 && i >= -24) return [PLAIN[PLAIN_ROW[-i - 12]], PLAIN_CELL[-i - 12]];
  throw new Error(`no width table for ${JSON.stringify(font)}`);
}

// GetTextExtentPoint32A
export function textExtent(text, font) {
  const [w, cell] = metrics(font);
  let cx = 0;
  for (let i = 0; i < text.length; i++) cx += w[text.charCodeAt(i) & 0xFF];
  return [cx, cell[0]];
}

// XDrawPort::GetTextRect 0x00415340
export function getTextRect(text, flags, size) {
  const [cx, cy] = textExtent(text, getHFont(flags, size));
  return [0, 0, cx, cy];
}

// XDrawPort::CutTextToLength 0x00414B30 -> [font, text, what the rect moves down]
export function cutTextToLength(font, flags, text, most) {
  if (textExtent(text, font)[0] <= most) return [font, text, 0];
  font = getHFont(flags, 0);
  if (textExtent(text, font)[0] <= most) return [font, text, 2];
  const room = most - (textExtent('MM..', font)[0] - textExtent('MM', font)[0]);
  let n = text.length - 1;
  while (n > 0 && textExtent(text.slice(0, n), font)[0] > room) n--;
  if (n > 0) text = text.slice(0, n);
  return [font, `${text}..`, 2];        // (nothing fits: the whole text + "..")
}

// XDrawText 0x00414CF0 up to its DrawTextA -> the call
export function xDrawText(text, rect, color, bg, flags, size, most) {
  const format = (flags & 8 ? DT_CENTER : 0) | (flags & 0x10 ? DT_RIGHT : 0);
  let font = getHFont(flags, size), dy = 0;
  if (most) [font, text, dy] = cutTextToLength(font, flags, text, most);
  return { text, rect: [rect[0], rect[1] + dy, rect[2], rect[3] + dy], color, bg, format, font };
}

export function centreOn(r, area) {
  const dx = cDiv2(area[0] + area[2]) - cDiv2(r[0] + r[2]);
  const dy = cDiv2(area[1] + area[3]) - cDiv2(r[1] + r[3]);
  return [r[0] + dx, r[1] + dy, r[2] + dx, r[3] + dy];
}

// A pet button's text (Sprite_Case::Draw 0x0055F325..0x0055F45E, Sprite_Adpt::Draw 0x0055A625..0x0055A764):
// a pet's name right of its icon, or (null) "Pick A Pet" on the whole button moved by the press both ways.
// Bold, size 1, centred, not left of that area, cut to its width
export function buttonText(name, butt, icon, press) {
  let area;
  if (name !== null) area = [icon[2], butt[1] + press, butt[2], butt[3] + press];
  else { name = 'Pick A Pet'; area = butt.map((v) => v + press); }   // 0x00630098
  const r = centreOn(getTextRect(name, 1, 1), area);
  if (r[0] < area[0]) { const d = area[0] - r[0]; r[0] += d; r[2] += d; }
  return xDrawText(name, r, WHITE, TRANSPARENT, 1, 1, area[2] - area[0]);
}

// A line of the heart (Sprite_Hart::Draw 0x005636B9..0x00563935): bold, size 3, or 2 when that is wider than
// the sprite's rect, centred on it and moved `up`; the right edge the sprite's (a line still too wide is
// clipped there, not cut)
export function lineText(text, rect, up) {
  let size = 3, r = getTextRect(text, 1, 3);
  if (r[2] - r[0] > rect[2] - rect[0]) { size = 2; r = getTextRect(text, 1, 2); }
  r = centreOn(r, rect);
  r[2] = rect[2];
  r[1] -= up; r[3] -= up;
  return xDrawText(text, r, WHITE, TRANSPARENT, 1, size, 0);
}

// A pet's LoadInfo name (+0x369A). PORT: '' for a harness pet without a LoadInfo
export function petName(b) {
  let s = '';
  if (b.loadinfo) for (const c of b.loadinfo.name) { if (c === 0) break; s += String.fromCharCode(c); }
  return s;
}

// DrawTextA's prefix characters (no DT_NOPREFIX): "&x" -> x underlined, "&&" -> "&".
// -> [the text drawn, the index underlined or -1: the last one]. [ORIG-BUG OB-200]
export function prefix(text) {
  let out = '', under = -1;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '&') {
      if (++i === text.length) break;
      if (text[i] !== '&') under = out.length;
    }
    out += text[i];
  }
  return [out, under];
}

// XDrawPort::XFillRect 0x00413FD0, clipped to the port
export function fillRect(port, rect, color) {
  const l = Math.max(rect[0], 0), t = Math.max(rect[1], 0), r = Math.min(rect[2], port.W), b = Math.min(rect[3], port.H);
  if (l < r) for (let y = t; y < b; y++) port.img.fill(color, y * port.W + l, y * port.W + r);
}

let painter = null;
export function setPainter(f) { painter = f; }
// the scene's text op (scene.js drawSprite, xstage.js)
export function drawCall(port, call) { if (painter !== null) painter(port, call); }

// the calls of the area's sprites, in drawing order (for the fixtures)
export function texts(run) {
  const out = [];
  for (const p of run.area) {
    const ops = p.caseDraw ? p.caseDraw() : p.id === 'hart' && p.toyDraw ? p.toyDraw() : [];
    for (const op of ops) if (op[0] === 'text') out.push([op[1].text, op[1].font.size, op[1].rect, op[1].color]);
  }
  return out;
}

// PORT: the page's glyphs: the browser's nearest font at the em height GDI's cell has (cell minus internal
// leading), one glyph at a time at GDI's advance widths (so the text fills exactly the rect), its baseline at
// GDI's ascent, 1 bit per pixel (GDI does not smooth in an 8-bit DIB); an opaque background fills the text's
// cells first. Left-aligned: no ported caller sets DT_CENTER / DT_RIGHT
const SANS = '"MS Sans Serif", "Microsoft Sans Serif", Arial, sans-serif', SERIF = '"Times New Roman", "Liberation Serif", serif';
const CSS = ['bold 10px Arial, "Liberation Sans", sans-serif', `bold 11px ${SANS}`, `bold 11px ${SANS}`, `bold 24px ${SERIF}`];
function cssFont(font) {
  if (font.size >= 0) return CSS[font.size];
  const h = metrics(font)[1][0];
  return font.height <= 16 ? `${h === 13 ? 11 : 13}px ${SANS}` : `${Math.round(h * 0.9)}px ${SERIF}`;
}
const PAD = 4, THRESHOLD = 112;
export function canvasPainter(doc = document) {
  const glyphs = new Map();
  let ctx = null;
  const cp1252 = new TextDecoder('windows-1252');
  const glyph = (code, font) => {
    const key = font.size * 256 + code;
    let g = glyphs.get(key);
    if (g) return g;
    const [widths, [h, asc]] = metrics(font), w = widths[code] + 2 * PAD;
    if (ctx === null) ctx = doc.createElement('canvas').getContext('2d', { willReadFrequently: true });
    ctx.canvas.width = w; ctx.canvas.height = h;                 // clears it and its state
    ctx.font = cssFont(font);
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(cp1252.decode(Uint8Array.of(code)), PAD, asc);
    const d = ctx.getImageData(0, 0, w, h).data;
    g = [];                                                      // [dx, dy] of the set pixels
    for (let i = 0; i < w * h; i++) if (d[4 * i + 3] >= THRESHOLD) g.push([i % w - PAD, Math.floor(i / w)]);
    glyphs.set(key, g);
    return g;
  };
  return (port, call) => {
    const [s, under] = prefix(call.text), font = call.font, [widths, cell] = metrics(font);
    const [l, t, r, b] = call.rect;
    if (call.bg >= 0) {
      const [cx, cy] = textExtent(s, font);
      fillRect(port, [l, t, Math.min(r, l + cx), Math.min(b, t + cy)], call.bg);
    }
    const x0 = Math.max(l, 0), y0 = Math.max(t, 0), x1 = Math.min(r, port.W), y1 = Math.min(b, port.H);
    const set = (x, y) => { if (x >= x0 && x < x1 && y >= y0 && y < y1) port.img[y * port.W + x] = call.color; };
    let x = l;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i) & 0xFF, w = widths[c];
      for (const [dx, dy] of glyph(c, font)) set(x + dx, t + dy);
      if (i === under) for (let k = 0; k < w; k++) set(x + k, t + cell[1] + 1);
      x += w;
    }
  };
}
