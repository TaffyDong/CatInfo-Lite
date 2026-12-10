/**
 * 站点外观状态（主题色 / 站点名 / 标语 / 主页图片）。
 * - 全局 reactive，供任意页面读取；
 * - applyTheme：把主题色写入 CSS 变量并同步 <meta name="theme-color">；
 * - 站点设置保存后调用 applySite 即可全站立即生效（无需刷新）。
 */
import { reactive } from 'vue';
import { DEFAULT_SITE_NAME, DEFAULT_SLOGAN, DEFAULT_THEME_COLOR } from '@catinfo/shared';

export interface PublicSiteSettings {
  siteName: string;
  themeColor: string;
  slogan: string;
  hasHomeImage: boolean;
}

export const site = reactive<PublicSiteSettings>({
  siteName: DEFAULT_SITE_NAME,
  themeColor: DEFAULT_THEME_COLOR,
  slogan: DEFAULT_SLOGAN,
  hasHomeImage: false
});

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return [244, 162, 97];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 按比例加深颜色，用于派生 --brand-deep。 */
function shade([r, g, b]: [number, number, number], factor: number): string {
  const clamp = (x: number) => Math.max(0, Math.min(255, Math.round(x * factor)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
  );
}

/** 应用主题色：覆盖 --brand / --brand-deep / --brand-rgb 并同步 meta theme-color。 */
export function applyTheme(themeColor: string): void {
  const color = /^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : DEFAULT_THEME_COLOR;
  const rgb = hexToRgb(color);
  const root = document.documentElement;
  root.style.setProperty('--brand', color);
  root.style.setProperty('--brand-deep', shade(rgb, 0.82));
  root.style.setProperty('--brand-rgb', rgb.join(', '));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', color);
}

/** 合并站点设置并应用（主题色变化会刷新 CSS 变量与 meta）。 */
export function applySite(next: Partial<PublicSiteSettings>): void {
  if (next.siteName !== undefined) site.siteName = next.siteName;
  if (next.slogan !== undefined) site.slogan = next.slogan;
  if (next.hasHomeImage !== undefined) site.hasHomeImage = next.hasHomeImage;
  if (next.themeColor !== undefined) {
    site.themeColor = next.themeColor;
    applyTheme(next.themeColor);
  }
}

/** 主页图片公开地址（带时间戳避免浏览器缓存旧图）。 */
export function homeImageUrl(): string {
  return site.hasHomeImage ? `/api/public/site/home-image?t=${Date.now()}` : '';
}

/** 由「页面名 + 站点名」拼装浏览器标题。 */
export function buildTitle(pageName: string | undefined, siteName: string = site.siteName): string {
  return pageName ? `${pageName}-${siteName}` : siteName;
}

/** 按当前站点名刷新 document.title（后台保存站点名后立即生效）。 */
export function refreshTitle(pageName: string | undefined): void {
  document.title = buildTitle(pageName, site.siteName);
}
