/** 前端通用工具：年龄展示、文件读取、3:4 裁切并压缩、下载。 */
import { formatAge } from '@catinfo/shared';
import type { BirthDate } from '@catinfo/shared';

export function currentYearMonth(): { year: number; month: number } {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1 };
}

/** 年龄展示「X 岁 Y 个月」（不足 1 岁「Y 个月」）。推测时后端 birth.estimated=true 由模板决定是否加后缀。 */
export function ageText(birth: BirthDate): string {
  try {
    return formatAge(birth, currentYearMonth(), false);
  } catch {
    return '';
  }
}

/** 文件 → dataURL */
export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('读取文件失败'));
    r.readAsDataURL(file);
  });
}

export function dataUrlToBase64(dataUrl: string): string {
  const idx = dataUrl.indexOf(',');
  return idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片加载失败'));
    img.src = src;
  });
}

/**
 * 把图片中心裁切为 3:4，压缩到目标字节上限（默认 1.5MB，适配 D1 2MB BLOB 限制）。
 * 返回 { base64, contentType:'image/jpeg' }。
 */
export async function cropToThreeFour(
  file: File,
  maxBytes = 1_500_000
): Promise<{ base64: string; contentType: 'image/jpeg'; dataUrl: string }> {
  const dataUrl = await readFileAsDataURL(file);
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  // 目标 3:4（宽:高 = 3:4）。求能容纳的最大中心区域。
  let cropW: number;
  let cropH: number;
  if (w / h > 3 / 4) {
    // 太宽：以高为准
    cropH = h;
    cropW = Math.round((h * 3) / 4);
  } else {
    cropW = w;
    cropH = Math.round((w * 4) / 3);
  }
  const sx = Math.round((w - cropW) / 2);
  const sy = Math.round((h - cropH) / 2);

  // 输出尺寸：控制高度 ≤ 1440，兼顾清晰与体积
  const outH = Math.min(cropH, 1440);
  const outW = Math.round((outH * 3) / 4);
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建画布');
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

  let quality = 0.85;
  let out = canvas.toDataURL('image/jpeg', quality);
  let base64 = dataUrlToBase64(out);
  // 压缩到上限内
  while (base64.length * 0.75 > maxBytes && quality > 0.4) {
    quality -= 0.1;
    out = canvas.toDataURL('image/jpeg', quality);
    base64 = dataUrlToBase64(out);
  }
  return { base64, contentType: 'image/jpeg', dataUrl: out };
}

/** 下载 Blob/文本 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 时间格式：把 YYYY-MM 显示为「YYYY 年 M 月」 */
export function ymText(ym?: { year: number; month: number }): string {
  if (!ym) return '';
  return `${ym.year} 年 ${ym.month} 月`;
}

/** 日期格式：YYYY-MM-DD 原样，空则空 */
export function dateText(s?: string): string {
  return s || '';
}
