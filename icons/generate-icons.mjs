/* icons/generate-icons.mjs - dev-only PNG export for the SVG source icons.
   Run: node icons/generate-icons.mjs
   No dependencies. Draws the same shapes as icon.svg with 4x supersampling,
   writes PNG 192/512, maskable 192/512, apple-touch-icon-180 and a 96 px notification badge. */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const TEAL = [11, 107, 96, 255];
const CREAM = [247, 246, 242, 255];
const WHITE = [255, 255, 255, 255];
const TRANSPARENT = [0, 0, 0, 0];

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuffer, data]);
  const output = Buffer.alloc(body.length + 8);
  output.writeUInt32BE(data.length, 0);
  body.copy(output, 4);
  output.writeUInt32BE(crc32(body), body.length + 4);
  return output;
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function glyphCoverage(x, y, size, config) {
  const cx = size / 2;
  const cy = size / 2;
  let inside = false;

  if (config.ring) {
    const radius = size * config.ringRadius;
    const halfWidth = (size * config.ringWidth) / 2;
    const distance = Math.abs(Math.hypot(x - cx, y - cy) - radius);
    if (distance <= halfWidth) inside = true;
  }

  const dropCy = size * config.dropCenterY;
  const dropR = size * config.dropRadius;
  if (!inside) {
    const inCircle = Math.hypot(x - cx, y - dropCy) <= dropR;
    if (inCircle) inside = true;
    else if (y < dropCy) {
      const apexY = dropCy - dropR * 1.84;
      if (y >= apexY) {
        const span = dropR * ((y - apexY) / (dropCy - apexY));
        if (Math.abs(x - cx) <= span) inside = true;
      }
    }
  }
  return inside;
}

function renderIcon(size, config) {
  const out = Buffer.alloc(size * size * 4);
  const samples = 2;
  const background = config.background;
  const foreground = config.foreground;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let hits = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const x = px + (sx + 0.5) / samples;
          const y = py + (sy + 0.5) / samples;
          if (glyphCoverage(x, y, size, config)) hits += 1;
        }
      }
      const alpha = hits / (samples * samples);
      const offset = (py * size + px) * 4;
      // Composite foreground over the background; both may be transparent.
      const bgA = background[3] / 255;
      const fgA = foreground[3] / 255 * alpha;
      const outA = fgA + bgA * (1 - fgA);
      const mix = outA === 0 ? 0 : fgA / outA;
      for (let channel = 0; channel < 3; channel += 1) {
        const bgValue = background[channel];
        const fgValue = foreground[channel];
        out[offset + channel] = Math.round(fgValue * mix + bgValue * (1 - mix));
      }
      out[offset + 3] = Math.round(outA * 255);
    }
  }
  return out;
}

const standard = {
  background: TEAL,
  foreground: CREAM,
  ring: true,
  ringRadius: 158 / 512,
  ringWidth: 22 / 512,
  dropCenterY: 276 / 512,
  dropRadius: 60 / 512
};

const maskable = {
  background: TEAL,
  foreground: CREAM,
  ring: true,
  ringRadius: 132 / 512,
  ringWidth: 20 / 512,
  dropCenterY: 281 / 512,
  dropRadius: 48 / 512
};

const badge = {
  background: TRANSPARENT,
  foreground: WHITE,
  ring: false,
  ringRadius: 0,
  ringWidth: 0,
  dropCenterY: 266 / 512,
  dropRadius: 150 / 512
};

const jobs = [
  ['icon-192.png', 192, standard],
  ['icon-512.png', 512, standard],
  ['maskable-192.png', 192, maskable],
  ['maskable-512.png', 512, maskable],
  ['apple-touch-icon-180.png', 180, standard],
  ['icon-96.png', 96, badge]
];

for (const [name, size, config] of jobs) {
  const png = encodePng(size, size, renderIcon(size, config));
  writeFileSync(join(here, name), png);
  console.log('Wrote', name, size + 'x' + size, png.length + ' bytes');
}
