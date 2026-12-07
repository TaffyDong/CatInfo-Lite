import { describe, it, expect } from 'vitest';
import {
  ApiError,
  base64ToBytes,
  base64UrlToBytes,
  bytesToBase64,
  bytesToBase64Url,
  fail,
  isoDateFromMs,
  isoTimestampFromMs,
  jsonError,
  stringToBase64Url,
  timingSafeEqual
} from '../src/util';

describe('util · base64 编解码', () => {
  it('bytes 经过 base64 往返一致', () => {
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255, 128, 64]);
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
  });

  it('bytes 经过 base64url 往返一致且不含 + / =', () => {
    const bytes = new Uint8Array([251, 255, 190, 1, 2, 3]);
    const encoded = bytesToBase64Url(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(Array.from(base64UrlToBytes(encoded))).toEqual(Array.from(bytes));
  });

  it('字符串编码为 base64url 可解回原文', () => {
    const s = '{"exp":1700000000,"iat":1}&中文';
    expect(new TextDecoder().decode(base64UrlToBytes(stringToBase64Url(s)))).toBe(s);
  });
});

describe('util · timingSafeEqual', () => {
  it('相同数组返回 true', () => {
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
  });
  it('长度或内容不同返回 false', () => {
    expect(timingSafeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
    expect(timingSafeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
  });
});

describe('util · 时间格式化', () => {
  it('格式化为 ISO 日期', () => {
    expect(isoDateFromMs(Date.UTC(2026, 11, 6, 5, 30))).toBe('2026-12-06');
  });
  it('格式化为 ISO 时间戳', () => {
    expect(isoTimestampFromMs(Date.UTC(2026, 11, 6, 5))).toBe('2026-12-06T05:00:00.000Z');
  });
});

describe('util · ApiError / jsonError', () => {
  it('fail 抛出带 status/code 的 ApiError', () => {
    try {
      fail(418, 'TEAPOT', '茶壶');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(418);
      expect((err as ApiError).code).toBe('TEAPOT');
    }
  });

  it('jsonError 生成统一错误体并带 no-store 头', async () => {
    let cacheHeader: string | undefined;
    const fakeContext = {
      header: (name: string, value: string) => {
        if (name.toLowerCase() === 'cache-control') cacheHeader = value;
      },
      json: (body: unknown, status: number) =>
        new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
    } as unknown as Parameters<typeof jsonError>[0];

    const res = jsonError(fakeContext, 400, 'BAD_REQUEST', '参数错误');
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'BAD_REQUEST', message: '参数错误' } });
    expect(cacheHeader).toBe('no-store');
  });
});
