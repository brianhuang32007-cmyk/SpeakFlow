// Draws the menu bar / tray microphone icon and writes it as PNG files.
// No image libraries needed: the PNG is encoded by hand with zlib.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// The microphone, described on a 16 x 16 grid (y grows downward).
function insideMic(x, y) {
  // Capsule body.
  const cy = Math.min(Math.max(y, 4.2), 7.6);
  if (Math.hypot(x - 8, y - cy) <= 2.4) return true;
  // U-shaped holder under the body.
  const r = Math.hypot(x - 8, y - 7.6);
  if (y >= 7.6 && r >= 3.9 && r <= 5.0) return true;
  // Stem and base.
  if (Math.abs(x - 8) <= 0.55 && y >= 12.2 && y <= 14.2) return true;
  if (Math.abs(x - 8) <= 2.6 && y >= 13.6 && y <= 14.6) return true;
  return false;
}

function draw(size, [r, g, b]) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // supersampling for smooth edges
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let hits = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 16;
          const y = ((py + (sy + 0.5) / ss) / size) * 16;
          if (insideMic(x, y)) hits++;
        }
      }
      const i = (py * size + px) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = Math.round((hits / (ss * ss)) * 255);
    }
  }
  return png(size, rgba);
}

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
// macOS "template" images: black with alpha, the system recolors them.
fs.writeFileSync(path.join(out, 'trayTemplate.png'), draw(16, [0, 0, 0]));
fs.writeFileSync(path.join(out, 'trayTemplate@2x.png'), draw(32, [0, 0, 0]));
// Windows and Linux trays are usually dark, so use a light icon there.
fs.writeFileSync(path.join(out, 'tray-light.png'), draw(32, [240, 240, 240]));
console.log('Wrote icons to', out);
