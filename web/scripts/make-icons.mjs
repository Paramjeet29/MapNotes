// Draws the app icon (a folded map with a pin) as PNGs, with no image libraries.
// Run once after changing the design: node web/scripts/make-icons.mjs
// Writes web/public/icons/*.png and web/public/favicon.svg.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "../public");
mkdirSync(join(out, "icons"), { recursive: true });

const INK = [29, 29, 27];
const PAPER = [246, 245, 241];
const FOLD = [214, 225, 247];
const BLUE = [43, 85, 196];

// Shapes in a 0..1 square.
const panels = [
  { color: PAPER, pts: [[0.22, 0.3], [0.4, 0.24], [0.4, 0.7], [0.22, 0.76]] },
  { color: FOLD, pts: [[0.4, 0.24], [0.6, 0.3], [0.6, 0.76], [0.4, 0.7]] },
  { color: PAPER, pts: [[0.6, 0.3], [0.78, 0.24], [0.78, 0.7], [0.6, 0.76]] },
];
const pin = { cx: 0.5, cy: 0.47, r: 0.07, hole: 0.028 };

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inRoundedSquare(x, y, r) {
  const cx = Math.min(Math.max(x, r), 1 - r);
  const cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

/** Colour at a point, or null for transparent. scale < 1 shrinks the drawing (maskable). */
function sample(x, y, { radius, scale }) {
  if (radius > 0 && !inRoundedSquare(x, y, radius)) return null;
  const u = (x - 0.5) / scale + 0.5;
  const v = (y - 0.5) / scale + 0.5;
  const d = Math.hypot(u - pin.cx, v - pin.cy);
  if (d <= pin.hole) return PAPER;
  if (d <= pin.r) return BLUE;
  for (const p of panels) if (inPoly(u, v, p.pts)) return p.color;
  return INK;
}

function render(size, opts) {
  const SS = 4; // 4×4 samples per pixel for smooth edges
  const px = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = sample((pxl + (sx + 0.5) / SS) / size, (py + (sy + 0.5) / SS) / size, opts);
          if (c) {
            r += c[0];
            g += c[1];
            b += c[2];
            a++;
          }
        }
      }
      const i = (py * size + pxl) * 4;
      px[i] = a ? Math.round(r / a) : 0;
      px[i + 1] = a ? Math.round(g / a) : 0;
      px[i + 2] = a ? Math.round(b / a) : 0;
      px[i + 3] = Math.round((a / (SS * SS)) * 255);
    }
  }
  return png(size, px);
}

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const files = {
  "icons/icon-192.png": render(192, { radius: 0.22, scale: 1 }),
  "icons/icon-512.png": render(512, { radius: 0.22, scale: 1 }),
  // Android crops maskable icons to a circle: full bleed, drawing kept in the middle 80%.
  "icons/icon-512-maskable.png": render(512, { radius: 0, scale: 0.8 }),
  // iOS rounds the corners itself and shows transparency as black.
  "icons/apple-touch-icon.png": render(180, { radius: 0, scale: 1 }),
};
for (const [name, buf] of Object.entries(files)) writeFileSync(join(out, name), buf);

const rgb = (c) => `rgb(${c.join(" ")})`;
const pts = (p) => p.map(([x, y]) => `${x * 64},${y * 64}`).join(" ");
writeFileSync(
  join(out, "favicon.svg"),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="14" fill="${rgb(INK)}"/>
${panels.map((p) => `  <polygon points="${pts(p.pts)}" fill="${rgb(p.color)}"/>`).join("\n")}
  <circle cx="${pin.cx * 64}" cy="${pin.cy * 64}" r="${pin.r * 64}" fill="${rgb(BLUE)}"/>
  <circle cx="${pin.cx * 64}" cy="${pin.cy * 64}" r="${pin.hole * 64}" fill="${rgb(PAPER)}"/>
</svg>
`,
);
console.log("Wrote", Object.keys(files).join(", "), "and favicon.svg");
