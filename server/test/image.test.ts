import { describe, it, expect } from 'vitest';
import { getImageInfo, isThreeByFour } from '../src/image';
import { makeJpeg, makePng } from './helpers/app';

describe('image · getImageInfo', () => {
  it('解析 PNG 宽高', () => {
    expect(getImageInfo(makePng(300, 400))).toEqual({ width: 300, height: 400, format: 'png' });
  });

  it('解析 JPEG 宽高', () => {
    expect(getImageInfo(makeJpeg(300, 400))).toEqual({ width: 300, height: 400, format: 'jpeg' });
  });

  it('非法字节返回 null', () => {
    expect(getImageInfo(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
  });

  it('PNG 宽高为 0 返回 null', () => {
    expect(getImageInfo(makePng(0, 400))).toBeNull();
  });

  it('截断的 JPEG 返回 null', () => {
    expect(getImageInfo(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

describe('image · isThreeByFour', () => {
  it('300x400 为 3:4', () => {
    expect(isThreeByFour(300, 400)).toBe(true);
  });
  it('300x300 不是 3:4', () => {
    expect(isThreeByFour(300, 300)).toBe(false);
  });
  it('宽或高为 0 时不是 3:4', () => {
    expect(isThreeByFour(0, 0)).toBe(false);
  });
});
