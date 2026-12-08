// Generates the Android launcher icons from the NuVerter brand mark.
//
// Android 8+ composites an adaptive icon out of a foreground layer (108dp canvas, the
// mark must live inside the middle 72dp safe zone) drawn over a background layer. The old
// resources shipped the finished rounded-square icon as the *foreground* over a white
// background, so the launcher masked a white square with tiny corners.
//
// Run: node tauri/scripts/make-android-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RES = join(HERE, '..', 'src-tauri', 'gen', 'android', 'app', 'src', 'main', 'res');

// Brand mark, expressed in the 36x36 space used by web/assets/nuverter-icon.svg
const GRADIENT = [
  [0.0, [167, 139, 250]], // #A78BFA
  [0.52, [124, 58, 237]], // #7C3AED
  [1.0, [16, 185, 129]]   // #10B981
];
const RECT = { x0: 1, y0: 1, x1: 35, y1: 35, r: 10 };
const G0 = [2, 2];
const G1 = [34, 34];
const GLYPH = [[14.4, 11.2], [26.6, 18], [14.4, 24.8]];
const GLYPH_CENTER = [20.5, 18];
const GLYPH_WIDTH = 12.2;
const DOT = { cx: 12.1, cy: 18, r: 2.1 };

// ---------------------------------------------------------------- PNG writing
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // truecolour + alpha
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------------------------------------------------------------- shape tests
function inRoundedRect(x, y, inset, radius) {
  const half = 0.5 - inset;
  const qx = Math.abs(x - 0.5) - (half - radius);
  const qy = Math.abs(y - 0.5) - (half - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  return outside + Math.min(Math.max(qx, qy), 0) <= radius;
}

function inCircle(x, y, cx, cy, r) {
  return Math.hypot(x - cx, y - cy) <= r;
}

function sign(ax, ay, bx, by, cx, cy) {
  return (ax - cx) * (by - cy) - (bx - cx) * (ay - cy);
}

function inTriangle(px, py, tri) {
  const [a, b, c] = tri;
  const d1 = sign(px, py, a[0], a[1], b[0], b[1]);
  const d2 = sign(px, py, b[0], b[1], c[0], c[1]);
  const d3 = sign(px, py, c[0], c[1], a[0], a[1]);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

function gradientAt(x, y) {
  const dx = G1[0] - G0[0];
  const dy = G1[1] - G0[1];
  const t = Math.min(1, Math.max(0, ((x - G0[0]) * dx + (y - G0[1]) * dy) / (dx * dx + dy * dy)));
  for (let i = 1; i < GRADIENT.length; i++) {
    const [t1, c1] = GRADIENT[i];
    if (t <= t1) {
      const [t0, c0] = GRADIENT[i - 1];
      const k = (t - t0) / (t1 - t0);
      return [0, 1, 2].map((j) => Math.round(c0[j] + (c1[j] - c0[j]) * k));
    }
  }
  return GRADIENT[GRADIENT.length - 1][1];
}

// ---------------------------------------------------------------- rendering
const SS = 4; // supersampling grid per pixel

function render(size, { shape, mark, glyphScale = 1 }) {
  const out = Buffer.alloc(size * size * 4);
  const cover = SS * SS;
  const drawBackground = shape !== 'fg';
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let bgHits = 0;
      let glyphHits = 0;
      let dotHits = 0;
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (drawBackground && (shape === 'round' ? inCircle(x, y, 0.5, 0.5, 0.5) : inRoundedRect(x, y, RECT.x0 / 36, RECT.r / 36))) {
            bgHits++;
            const c = gradientAt(x * 36, y * 36);
            r += c[0]; g += c[1]; b += c[2];
          }
          // Validate the mark in the brand's own 36x36 space.
          if (mark === 'full') {
            if (inTriangle(x * 36, y * 36, GLYPH)) glyphHits++;
            if (inCircle(x * 36, y * 36, DOT.cx, DOT.cy, DOT.r)) dotHits++;
          } else {
            const span = 36 / glyphScale;
            const bx = GLYPH_CENTER[0] + (x - 0.5) * span;
            const by = GLYPH_CENTER[1] + (y - 0.5) * span;
            if (inTriangle(bx, by, GLYPH)) glyphHits++;
          }
        }
      }
      let a = bgHits / cover;
      let cr = bgHits ? r / bgHits : 0;
      let cg = bgHits ? g / bgHits : 0;
      let cb = bgHits ? b / bgHits : 0;
      // White mark composited over the background (or straight onto transparency).
      const white = (glyphHits / cover) + (dotHits / cover) * 0.55;
      if (white > 0) {
        const k = Math.min(1, white);
        cr = cr * (1 - k) + 255 * k;
        cg = cg * (1 - k) + 255 * k;
        cb = cb * (1 - k) + 255 * k;
        a = shape === 'fg' ? Math.min(1, a + k) : Math.min(1, a);
      }
      const i = (py * size + px) * 4;
      out[i] = cr;
      out[i + 1] = cg;
      out[i + 2] = cb;
      out[i + 3] = Math.round(a * 255);
    }
  }
  return out;
}

const DENSITIES = [
  ['mdpi', 1],
  ['hdpi', 1.5],
  ['xhdpi', 2],
  ['xxhdpi', 3],
  ['xxxhdpi', 4]
];

// 108dp adaptive foreground drawn at 40% of the canvas so the glyph survives every mask.
const FOREGROUND_GLYPH_SCALE = (0.4 * 36) / GLYPH_WIDTH;

let count = 0;
for (const [bucket, density] of DENSITIES) {
  const dir = join(RES, `mipmap-${bucket}`);
  mkdirSync(dir, { recursive: true });

  const legacy = Math.round(48 * density);
  writeFileSync(join(dir, 'ic_launcher.png'), encodePng(legacy, legacy, render(legacy, { shape: 'legacy', mark: 'full' })));
  writeFileSync(join(dir, 'ic_launcher_round.png'), encodePng(legacy, legacy, render(legacy, { shape: 'round', mark: 'full' })));

  const fg = Math.round(108 * density);
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), encodePng(fg, fg, render(fg, { shape: 'fg', mark: 'glyph', glyphScale: FOREGROUND_GLYPH_SCALE })));
  count += 3;
}

// Adaptive layers: gradient background + the foreground above (also reused as the
// monochrome source on Android 13+, where only its alpha is read).
const bg = join(RES, 'drawable', 'ic_launcher_background.xml');
mkdirSync(dirname(bg), { recursive: true });
writeFileSync(bg, `<?xml version="1.0" encoding="utf-8"?>
<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle">
  <gradient
    android:angle="315"
    android:type="linear"
    android:startColor="#A78BFA"
    android:centerColor="#7C3AED"
    android:endColor="#10B981" />
</shape>
`.replace(/\n/g, '\r\n'));

const anydpi = join(RES, 'mipmap-anydpi-v26');
mkdirSync(anydpi, { recursive: true });
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
  <background android:drawable="@drawable/ic_launcher_background"/>
  <monochrome android:drawable="@mipmap/ic_launcher_foreground"/>
</adaptive-icon>
`.replace(/\n/g, '\r\n');
writeFileSync(join(anydpi, 'ic_launcher.xml'), adaptive);
writeFileSync(join(anydpi, 'ic_launcher_round.xml'), adaptive);
count += 3;

console.log(`wrote ${count} Android icon resources into ${RES}`);
