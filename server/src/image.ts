/**
 * 轻量图片尺寸解析（仅读取 PNG / JPEG 的宽高，不依赖原生扩展）。
 * 用于上传照片时在服务端校验 3:4 比例（前端负责裁切）。
 */

export interface ImageInfo {
  width: number;
  height: number;
  format: 'png' | 'jpeg';
}

function readU32BE(b: Uint8Array, off: number): number {
  return ((b[off] << 24) >>> 0) + (b[off + 1] << 16) + (b[off + 2] << 8) + b[off + 3];
}

function isPng(b: Uint8Array): boolean {
  return (
    b.length >= 24 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  );
}

function isJpeg(b: Uint8Array): boolean {
  return b.length >= 4 && b[0] === 0xff && b[1] === 0xd8;
}

/** 解析图片尺寸；无法识别时返回 null。 */
export function getImageInfo(bytes: Uint8Array): ImageInfo | null {
  if (isPng(bytes)) {
    // PNG: 8 字节签名 + 4 字节长度 + 'IHDR' + 宽(4) + 高(4)
    const width = readU32BE(bytes, 16);
    const height = readU32BE(bytes, 20);
    if (!width || !height) return null;
    return { width, height, format: 'png' };
  }
  if (isJpeg(bytes)) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i += 1;
        continue;
      }
      let marker = bytes[i + 1];
      // 跳过填充的 0xFF
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      // 无长度字段的独立标记
      if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      // SOF0/1/2/3、SOF5/6/7、SOF9/10/11、SOF13/14/15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        const height = (bytes[i + 5] << 8) | bytes[i + 6];
        const width = (bytes[i + 7] << 8) | bytes[i + 8];
        if (!width || !height) return null;
        return { width, height, format: 'jpeg' };
      }
      if (len < 2) return null;
      i += 2 + len;
    }
  }
  return null;
}

/** 是否近似 3:4（宽:高 = 3:4）。默认允许 1% 误差。 */
export function isThreeByFour(width: number, height: number, tolerance = 0.01): boolean {
  if (!width || !height) return false;
  const target = height * 3;
  const actual = width * 4;
  return Math.abs(actual - target) <= Math.max(1, target * tolerance);
}
