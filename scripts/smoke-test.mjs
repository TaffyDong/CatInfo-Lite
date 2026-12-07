#!/usr/bin/env node
/**
 * 端到端联调 smoke test：真实起 Node 服务器（server/dist/node.js），跑关键链路。
 *
 * 前置：已执行 `npm run build`（需要 server/dist/node.js 与 web/dist）。
 * 用法：node scripts/smoke-test.mjs
 *
 * 自动：选空闲端口、起停子进程、用临时数据目录、跑完清理。
 * 失败时打印失败步骤与响应体片段，并以非 0 退出码结束。
 */
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { unzipSync, strFromU8 } from 'fflate';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..');

// ---------------- 工具：最小合法 PNG（3:4 用 300x400 纯色） ----------------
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
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function makeSolidPng(width, height, rgb = [120, 160, 200]) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6; // RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    for (let x = 0; x < width; x += 1) {
      const o = y * (stride + 1) + 1 + x * 4;
      raw[o] = rgb[0];
      raw[o + 1] = rgb[1];
      raw[o + 2] = rgb[2];
      raw[o + 3] = 255;
    }
  }
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0))]);
}

// ---------------- 工具：空闲端口 / 等待 ----------------
function pickFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------- 断言 ----------------
let passed = 0;
function ok(cond, msg) {
  if (!cond) throw new Error('断言失败：' + msg);
  passed += 1;
  console.log(`  ✓ ${msg}`);
}
function eq(a, b, msg) {
  if (a !== b) throw new Error(`断言失败：${msg}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`);
  passed += 1;
  console.log(`  ✓ ${msg}`);
}

// ---------------- HTTP 帮助 ----------------
let base;
async function req(method, p, { token, body, raw } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  let payload;
  if (raw !== undefined) {
    payload = raw;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(base + p, { method, headers, body: payload });
  const ct = res.headers.get('content-type') || '';
  let json;
  let buf;
  if (ct.includes('application/json')) json = await res.json();
  else buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, ct, json, buf };
}

// ---------------- 主流程 ----------------
let child;
let tempDir;

async function main() {
  const port = await pickFreePort();
  base = `http://127.0.0.1:${port}`;
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'catinfo-smoke-'));
  const exportUuid = 'smoke-export-' + Math.random().toString(36).slice(2, 10);

  const nodeEntry = path.join(repoRoot, 'server', 'dist', 'node.js');
  await fs.access(nodeEntry).catch(() => {
    throw new Error(`找不到 ${nodeEntry}，请先执行 npm run build`);
  });

  child = spawn(process.execPath, ['--import', path.join(repoRoot, 'server', 'register.mjs'), nodeEntry], {
    cwd: repoRoot,
    env: {
      ...process.env,
      PORT: String(port),
      CATINFO_DATA_DIR: tempDir,
      AUTH_ALGO: 'pbkdf2-sha256',
      EXPORT_UUID: exportUuid,
      WEB_DIST_DIR: path.join(repoRoot, 'web', 'dist')
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout.on('data', (d) => (logs += d.toString()));
  child.stderr.on('data', (d) => (logs += d.toString()));

  // 等待就绪
  let ready = false;
  for (let i = 0; i < 100; i += 1) {
    try {
      const r = await fetch(base + '/api/setup/state');
      if (r.ok) {
        ready = true;
        break;
      }
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  if (!ready) throw new Error('服务器未能就绪。子进程日志：\n' + logs);

  console.log(`\n[smoke] 服务器已启动 @ ${base}（data=${tempDir}）\n`);

  // 1. 初始状态
  console.log('[1] 设置向导初始状态');
  let r = await req('GET', '/api/setup/state');
  eq(r.status, 200, 'GET /api/setup/state 返回 200');
  eq(r.json.initialized, false, 'initialized=false');

  // 2. 提交向导 + 重复提交 409
  console.log('[2] 提交设置向导');
  const password = 'smoke-pass-123';
  r = await req('POST', '/api/setup/submit', {
    body: { deployment: 'server', storageBackend: 'local', adminPath: '/admin', password, siteDomain: 'example.com' }
  });
  eq(r.status, 200, 'POST /api/setup/submit 成功');
  r = await req('GET', '/api/setup/state');
  eq(r.json.initialized, true, '提交后 initialized=true');
  r = await req('POST', '/api/setup/submit', {
    body: { deployment: 'server', storageBackend: 'local', adminPath: '/admin', password }
  });
  eq(r.status, 409, '重复提交返回 409');

  // 3. 登录
  console.log('[3] 管理员登录');
  r = await req('POST', '/api/admin/login', { body: { password } });
  eq(r.status, 200, '正确密码登录 200');
  const token = r.json.token;
  ok(typeof token === 'string' && token.length > 10, '拿到 token');
  r = await req('POST', '/api/admin/login', { body: { password: 'wrong-pass' } });
  eq(r.status, 401, '错误密码登录 401');

  // 4. 新建宠物 + 列表排序
  console.log('[4] 新建宠物与列表排序');
  r = await req('POST', '/api/admin/pets', { token, body: { species: 'cat', name: 'Alpha', id: '7' } });
  eq(r.status, 201, '新建 id=7 返回 201');
  eq(r.json.pet.id, '007', 'id 7 自动补 0 为 007');
  r = await req('POST', '/api/admin/pets', { token, body: { species: 'cat', name: 'Draft', id: '42' } });
  eq(r.json.pet.id, '042', 'id 42 补 0 为 042（草稿，无照片）');
  r = await req('POST', '/api/admin/pets', { token, body: { species: 'dog', name: 'Beta', id: '3' } });
  eq(r.json.pet.id, '003', 'id 3 补 0 为 003');
  r = await req('GET', '/api/admin/pets', { token });
  eq(r.status, 200, 'GET /api/admin/pets 200');
  eq(r.json.pets.map((p) => p.id).join(','), '003,007,042', '列表按 id 升序（3 位字符串序）');

  // 5. 上传 3:4 照片（决定访客可见）
  console.log('[5] 上传 3:4 照片');
  const png = makeSolidPng(300, 400);
  r = await req('PUT', '/api/admin/pets/007/photo', {
    token,
    body: { base64: png.toString('base64'), contentType: 'image/png' }
  });
  eq(r.status, 200, 'PUT photo 200');
  ok(Boolean(r.json.pet.photo), '宠物已有照片（建档完成）');

  // 6. 访客可见性
  console.log('[6] 访客可见性');
  r = await req('GET', '/api/public/pets/7');
  eq(r.status, 200, '1 位 id=7 补 0 查到 007，200');
  ok(Boolean(r.json.photo), '访客响应含照片字段');
  r = await req('GET', '/api/public/pets/042');
  eq(r.status, 404, '草稿（无照片）对访客 404');

  // 7. 照片二进制
  console.log('[7] 访客照片二进制');
  r = await req('GET', '/api/public/pets/007/photo');
  eq(r.status, 200, 'GET 照片 200');
  ok(r.ct.includes('image/png'), '照片 Content-Type 为 image/png');
  ok(r.buf && r.buf.length === png.length, '照片字节数一致');

  // 8. 二维码
  console.log('[8] 二维码');
  r = await req('GET', '/api/admin/pets/007/qr', { token });
  eq(r.status, 200, 'GET qr 200');
  ok(r.ct.includes('image/png'), '二维码为 PNG');
  ok(r.buf && r.buf.length > 100, '二维码字节非空');

  // 9. 联系方式与走失场景切换
  console.log('[9] 联系方式按场景过滤 + 走失标记/取消');
  const hasChan = (cs, name) => Array.isArray(cs) && cs.some((x) => x.channel === name);
  r = await req('PUT', '/api/admin/pets/007/contact', {
    token,
    body: { phone: '13800138000', qq: '123456789', daily: { phone: true }, lost: { qq: true } }
  });
  eq(r.status, 200, '保存联系方式 200');
  r = await req('GET', '/api/public/pets/7');
  ok(hasChan(r.json.contacts, 'phone'), '日常场景：phone 可见');
  ok(!hasChan(r.json.contacts, 'qq'), '日常场景：qq 不公开（字段不出现）');
  r = await req('POST', '/api/admin/pets/007/lost', { token, body: { date: '2026-12-01', place: '小区花园' } });
  eq(r.status, 200, '标记走失 200');
  r = await req('GET', '/api/public/pets/7');
  eq(r.json.lost.isLost, true, '走失场景：lost.isLost=true');
  eq(r.json.lost.lostLocation, '小区花园', '走失场景：返回走失地点');
  ok(hasChan(r.json.contacts, 'qq'), '走失场景：qq 可见');
  ok(!hasChan(r.json.contacts, 'phone'), '走失场景：phone 不公开');
  r = await req('DELETE', '/api/admin/pets/007/lost', { token });
  eq(r.status, 200, '取消走失 200');
  r = await req('GET', '/api/public/pets/7');
  eq(r.json.lost.isLost, false, '取消后 isLost=false');
  ok(!('lostAt' in r.json.lost), '取消后已清除走失时间');
  ok(hasChan(r.json.contacts, 'phone'), '取消后恢复日常场景：phone 可见');

  // 10a. serverless 导出（EXPORT_UUID 触发 ZIP）
  console.log('[10a] serverless 语义导出（EXPORT_UUID → ZIP）');
  r = await req('GET', `/${exportUuid}`);
  eq(r.status, 200, 'GET /<EXPORT_UUID> 200');
  ok(r.ct.includes('application/zip'), 'Content-Type application/zip');
  const zipEntries = unzipSync(new Uint8Array(r.buf));
  ok(Boolean(zipEntries['data.json']), 'ZIP 内含 data.json');
  ok(Boolean(zipEntries['photos/007.png']), 'ZIP 内含照片 photos/007.png');
  const dataJsonText = strFromU8(zipEntries['data.json']);
  const dataJson = JSON.parse(dataJsonText);
  eq(dataJson.pets.length, 3, '导出含全部 3 只宠物');
  ok(dataJsonText.includes('13800138000'), '导出含未公开联系方式（phone）');
  ok(dataJsonText.includes('123456789'), '导出含未公开联系方式（qq）');
  ok(!dataJsonText.includes('passwordHash'), '导出 JSON 不含 passwordHash');
  ok(!dataJsonText.includes('adminPath'), '导出 JSON 不含 adminPath');

  // 10b. 服务器语义导出（<uuid>.json + <uuid>/ 双要素）
  console.log('[10b] 服务器语义导出（文件+目录双要素 → 落盘）');
  const sec = 'server-export-' + Math.random().toString(36).slice(2, 8);
  await fs.writeFile(path.join(tempDir, `${sec}.json`), '{}', 'utf8');
  await fs.mkdir(path.join(tempDir, sec), { recursive: true });
  r = await req('GET', `/${sec}`);
  eq(r.status, 200, 'GET /<secret> 触发导出（200）');
  const jsonOnDisk = JSON.parse(await fs.readFile(path.join(tempDir, `${sec}.json`), 'utf8'));
  ok(Array.isArray(jsonOnDisk.pets) && jsonOnDisk.pets.length === 3, '<uuid>.json 已写入导出 JSON（含全部宠物）');
  const zipOnDisk = await fs.readFile(path.join(tempDir, sec, 'catinfo-export.zip'));
  const diskZipEntries = unzipSync(new Uint8Array(zipOnDisk));
  ok(Boolean(diskZipEntries['data.json']), '<uuid>/catinfo-export.zip 存在且可解出 data.json');
  // 再触发一次，验证不删除暗号（可重复触发、覆盖写）
  r = await req('GET', `/${sec}`);
  eq(r.status, 200, '再次触发导出仍成功（不删除暗号）');
  ok(Boolean(await fs.stat(path.join(tempDir, `${sec}.json`))), '暗号 .json 文件仍在');
  ok((await fs.stat(path.join(tempDir, sec))).isDirectory(), '暗号目录仍在');

  console.log(`\n[smoke] 全部通过：${passed} 条断言 ✓\n`);
}

async function cleanup() {
  if (child && !child.killed) {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        child.kill('SIGKILL');
        resolve();
      }, 2000);
      child.once('exit', () => {
        clearTimeout(t);
        resolve();
      });
    });
  }
  if (tempDir) await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
}

main()
  .then(async () => {
    await cleanup();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error('\n[smoke] 失败：', err && err.message ? err.message : err);
    await cleanup();
    process.exit(1);
  });
