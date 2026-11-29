#!/usr/bin/env node
// Draw the app icons for the web app manifest and iOS home screen.
//
// Android and iOS will not take the SVG favicon, so the same mark has to exist
// as a PNG. Rather than ship a raster editor's output (which nothing here can
// regenerate), the artwork is drawn from the same geometry as public/favicon.svg
// and encoded by hand: a 4x supersampled canvas is averaged down for smooth
// edges, then written as a PNG with node:zlib. Deterministic, no dependencies.
//
//   node scripts/generate-icons.mjs

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = resolve(root, "public");

/** The brand purple used by the favicon. */
const BRAND = [0x67, 0x50, 0xa4];
const WHITE = [0xff, 0xff, 0xff];

/** Anti-aliasing: render at this many times the target size, then average down. */
const SUPERSAMPLE = 4;

// --- PNG encoding ---------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typed = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typed, data])), 0);
  return Buffer.concat([length, typed, data, crc]);
}

/** A PNG from raw RGBA bytes, one filter-free scanline per row. */
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0; // filter type: none
    rgba.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --- Geometry (normalised 0..1, matching the favicon's proportions) -------

/** The check mark, as two capsule-capped segments. */
const CHECK = { a: [0.3, 0.52], b: [0.44, 0.665], c: [0.72, 0.34], half: 0.058 };

function insideRoundedSquare(x, y, radius) {
  const rx = Math.min(Math.max(x, radius), 1 - radius);
  const ry = Math.min(Math.max(y, radius), 1 - radius);
  const dx = x - rx;
  const dy = y - ry;
  return dx * dx + dy * dy <= radius * radius;
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq ? ((px - ax) * dx + (py - ay) * dy) / lengthSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function insideCheck(x, y) {
  const { a, b, c, half } = CHECK;
  return Math.min(distanceToSegment(x, y, a, b), distanceToSegment(x, y, b, c)) <= half;
}

/**
 * One icon: a brand-purple tile carrying the white check. `radius` rounds the
 * corners (0 for a full-bleed tile, which is what iOS and maskable icons want).
 */
function drawIcon(size, radius) {
  const inner = size * SUPERSAMPLE;
  const rgba = Buffer.alloc(size * size * 4);
  const samples = SUPERSAMPLE * SUPERSAMPLE;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let alpha = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = (px * SUPERSAMPLE + sx + 0.5) / inner;
          const y = (py * SUPERSAMPLE + sy + 0.5) / inner;
          if (!insideRoundedSquare(x, y, radius)) continue;

          const [cr, cg, cb] = insideCheck(x, y) ? WHITE : BRAND;
          r += cr;
          g += cg;
          b += cb;
          alpha += 1;
        }
      }

      if (alpha === 0) continue;
      const index = (py * size + px) * 4;
      rgba[index] = Math.round(r / alpha);
      rgba[index + 1] = Math.round(g / alpha);
      rgba[index + 2] = Math.round(b / alpha);
      rgba[index + 3] = Math.round((alpha / samples) * 255);
    }
  }

  return encodePng(size, size, rgba);
}

mkdirSync(PUBLIC, { recursive: true });

/** Corner radius as a fraction of the size, so every scale matches. */
const RADIUS = 0.22;

const icons = [
  { name: "icon-192.png", size: 192, radius: RADIUS },
  { name: "icon-512.png", size: 512, radius: RADIUS },
  { name: "icon-maskable-512.png", size: 512, radius: 0 },
  { name: "apple-touch-icon.png", size: 180, radius: 0 },
];

for (const { name, size, radius } of icons) {
  const png = drawIcon(size, radius);
  writeFileSync(resolve(PUBLIC, name), png);
  console.log(`Wrote public/${name} (${size}x${size}, ${png.length} bytes).`);
}
