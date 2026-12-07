#!/usr/bin/env node
/**
 * 生成 PWA PNG 图标（纯 Node，仅用内置 zlib）。
 *
 * 视觉与 web/public/icon.svg 保持一致：
 *   - 橙色圆角底 #f4a261
 *   - 白色猫爪：一个椭圆掌垫 + 三个圆趾 + 两个侧圆
 *
 * 手写最小 PNG 编码器（RGBA / 8bit / 无滤波），用 4x4 超采样做抗锯齿。
 * 可重复执行，输出确定性字节。用法：node web/scripts/generate-icons.mjs
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

// ---------------- PNG 编码 ----------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

/** RGBA 像素缓冲 -> PNG Buffer。 */
function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, y * stride + stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------------- 几何（设计坐标空间 512） ----------------
const DESIGN = 512;
const BG = [244, 162, 97]; // #f4a261
const WHITE = [255, 255, 255];
const CORNER_R = 96;

function insideRoundedRect(x, y, size, r) {
  if (x < 0 || x > size || y < 0 || y > size) return false;
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

const ELLIPSE = { cx: 256, cy: 320, rx: 118, ry: 96 };
const CIRCLES = [
  { cx: 150, cy: 205, r: 52 },
  { cx: 256, cy: 170, r: 52 },
  { cx: 362, cy: 205, r: 52 },
  { cx: 120, cy: 300, r: 42 },
  { cx: 392, cy: 300, r: 42 }
];

function insidePaw(x, y) {
  const ex = (x - ELLIPSE.cx) / ELLIPSE.rx;
  const ey = (y - ELLIPSE.cy) / ELLIPSE.ry;
  if (ex * ex + ey * ey <= 1) return true;
  for (const c of CIRCLES) {
    const dx = x - c.cx;
    const dy = y - c.cy;
    if (dx * dx + dy * dy <= c.r * c.r) return true;
  }
  return false;
}

/** 渲染 size×size 的 RGBA 图标。 */
function render(size) {
  const SS = 4; // 超采样倍率
  const s = size / DESIGN;
  const out = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let aSum = 0;
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const x = ((px + (sx + 0.5) / SS) / s);
          const y = ((py + (sy + 0.5) / SS) / s);
          let col = null;
          if (insidePaw(x, y)) col = WHITE;
          else if (insideRoundedRect(x, y, DESIGN, CORNER_R)) col = BG;
          if (col) {
            aSum += 255;
            rSum += col[0] * 255;
            gSum += col[1] * 255;
            bSum += col[2] * 255;
          }
        }
      }
      const total = SS * SS;
      const idx = (py * size + px) * 4;
      if (aSum > 0) {
        out[idx] = Math.round(rSum / aSum);
        out[idx + 1] = Math.round(gSum / aSum);
        out[idx + 2] = Math.round(bSum / aSum);
        out[idx + 3] = Math.round(aSum / total);
      } else {
        out[idx] = 0;
        out[idx + 1] = 0;
        out[idx + 2] = 0;
        out[idx + 3] = 0;
      }
    }
  }
  return encodePng(size, size, out);
}

const here = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(here, '../public');
for (const size of [192, 512]) {
  const png = render(size);
  const target = path.join(publicDir, `icon-${size}.png`);
  writeFileSync(target, png);
  process.stdout.write(`generated ${target} (${png.length} bytes)\n`);
}
