/**
 * catinfo lite API 应用（阶段二：API 层）。
 *
 * 以 `createApp(deps)` 工厂形式导出，便于测试时注入 Storage 替身与环境配置。
 * 业务 API 一律挂在 `/api/...`；非 `/api` 请求交给 SPA 占位（静态托管留待下一阶段）。
 * 统一错误格式 `{ error: { code, message } }`；所有响应带 `Cache-Control: no-store`。
 */
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import QRCode from 'qrcode';
import { zipSync, strToU8 } from 'fflate';
import {
  computeDewormingStatus,
  computeTripleProgress,
  computeVaccinationStatus,
  deriveTripleCompletionDate,
  getNameColor,
  getLatestExternalRecord,
  getLatestInternalRecord,
  getVisibleContacts,
  generateRandomId,
  isProfileComplete,
  isValidIsoDate,
  isValidPhone,
  isValidQQ,
  normalizeVisitorId,
  validateDewormingValidity,
  validateNewId,
  validateVaccinationValidity,
  type CatTripleInfo,
  type Contact,
  type ContactChannel,
  type DewormingRecord,
  type Pet,
  type ReproductiveInfo,
  type Settings,
  type Sex,
  type StorageBackend,
  type TripleVersion,
  type VaccinationRecord,
  type VaccinationSet,
  type Validity,
  DEFAULT_SITE_NAME,
  DEFAULT_SLOGAN,
  DEFAULT_THEME_COLOR,
  SITE_NAME_MAX_LENGTH,
  SLOGAN_MAX_LENGTH
} from '@catinfo/shared';
import type { Storage } from './storage/types';
import { hashPassword, verifyPassword, type AuthAlgo } from './auth';
import { DEFAULT_SESSION_TTL_SECONDS, signToken, verifyToken } from './session';
import { getImageInfo, isThreeByFour } from './image';
import {
  ApiError,
  fail,
  isoDateFromMs,
  isoTimestampFromMs,
  jsonError,
  base64ToBytes
} from './util';

/** 服务端运行配置（可注入，便于测试）。 */
export interface AppConfig {
  /** 密码哈希算法，默认 bcrypt。 */
  authAlgo?: AuthAlgo;
  /** 会话有效期（秒），默认 12 小时。 */
  sessionTtlSeconds?: number;
  /** 当前时间（毫秒时间戳），默认 Date.now；测试可注入固定时钟。 */
  now?: () => number;
  /** 部署方式（决定导出暗号语义）。 */
  deployment?: 'serverless' | 'server';
  /** serverless 导出暗号（环境变量 EXPORT_UUID）。 */
  exportUuid?: string;
  /** 服务器模式程序根目录（导出暗号文件/文件夹所在处）。 */
  rootDir?: string;
}

export interface AppDeps {
  storage: Storage;
  config?: AppConfig;
}

/** 照片上传上限（§2.6：单张 ≤ 5MB）。 */
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
/** 主页自定义图片上传上限（5MB）。 */
const MAX_SITE_IMAGE_BYTES = 5 * 1024 * 1024;
/** 合法主题色格式：#rrggbb。 */
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png']);
const ALLOWED_BACKENDS: readonly StorageBackend[] = ['local', 'd1', 'kv', 'r2'];

type Json = Record<string, unknown>;

function jsonOk(c: Context, data: unknown, status = 200): Response {
  c.header('Cache-Control', 'no-store');
  return c.json(data as Json, status as 200);
}

async function readJson(c: Context): Promise<Json> {
  try {
    const body = await c.req.json();
    if (body && typeof body === 'object') return body as Json;
    fail(400, 'BAD_REQUEST', '请求体必须为 JSON 对象');
  } catch (err) {
    if (err instanceof ApiError) throw err;
    fail(400, 'BAD_REQUEST', '请求体不是合法 JSON');
  }
}

/** 后台路径校验：字母开头、不含 3 位连续数字的路径段。 */
function validateAdminPath(input: unknown): string {
  if (typeof input !== 'string') fail(400, 'BAD_REQUEST', '后台路径必须为字符串');
  const path = input.trim().replace(/^\/+/, '');
  if (!path) fail(400, 'BAD_REQUEST', '后台路径不能为空');
  if (!/^[A-Za-z]/.test(path)) fail(400, 'BAD_REQUEST', '后台路径必须以字母开头');
  for (const seg of path.split('/').filter((s) => s.length > 0)) {
    if (/\d{3}/.test(seg)) fail(400, 'BAD_REQUEST', '后台路径不能包含 3 位纯数字的路径段');
  }
  return '/' + path;
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

function asObject(v: unknown): Json | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : undefined;
}

function isTripleVersion(v: unknown): v is TripleVersion {
  return v === 1 || v === 2 || v === 3;
}

function parseValidity(input: unknown): Validity {
  const v = asObject(input);
  if (!v) fail(400, 'BAD_REQUEST', '有效期必须为对象');
  const value = v.value;
  const unit = v.unit;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    fail(400, 'BAD_REQUEST', '有效期数值必须为正数');
  }
  if (unit !== 'day' && unit !== 'month' && unit !== 'year') {
    fail(400, 'BAD_REQUEST', '有效期单位必须是 day/month/year');
  }
  return { value, unit };
}

function parseDrug(input: unknown) {
  const d = asObject(input);
  if (!d) fail(400, 'BAD_REQUEST', '药品信息必须为对象');
  const name = asString(d.name);
  const manufacturer = asString(d.manufacturer);
  const drugCode = asString(d.drugCode);
  const batchNo = asString(d.batchNo);
  if (!name || !manufacturer || !drugCode || !batchNo) {
    fail(400, 'BAD_REQUEST', '药品信息缺少必填字段（药品名/生产企业/兽药追溯码/兽药批号）');
  }
  const tradeName = asString(d.tradeName);
  const manufacturerContact = asString(d.manufacturerContact)?.trim();
  return {
    name,
    manufacturer,
    drugCode,
    batchNo,
    ...(tradeName ? { tradeName } : {}),
    ...(manufacturerContact ? { manufacturerContact } : {})
  };
}

function parseDewormingRecord(input: unknown, kind: 'internal' | 'external'): DewormingRecord {
  const v = asObject(input);
  if (!v) fail(400, 'BAD_REQUEST', '驱虫记录必须为对象');
  const date = asString(v.date);
  if (!date || !isValidIsoDate(date)) fail(400, 'BAD_REQUEST', '驱虫日期必须为合法的 YYYY-MM-DD');
  const drug = parseDrug(v.drug);
  const validity = parseValidity(v.validity);
  const combo = kind === 'internal' && v.combo === true;
  const check = validateDewormingValidity(validity, combo ? 'combo' : kind);
  if (!check.valid) fail(400, 'BAD_REQUEST', check.reason ?? '驱虫有效期非法');
  return { kind, combo, date, drug, validity };
}

function parseVaccinationRecord(input: unknown): VaccinationRecord {
  const v = asObject(input);
  if (!v) fail(400, 'BAD_REQUEST', '疫苗记录必须为对象');
  const date = asString(v.date);
  if (!date || !isValidIsoDate(date)) fail(400, 'BAD_REQUEST', '接种日期必须为合法的 YYYY-MM-DD');
  const drug = parseDrug(v.drug);
  const validity = parseValidity(v.validity);
  const check = validateVaccinationValidity(validity);
  if (!check.valid) fail(400, 'BAD_REQUEST', check.reason ?? '疫苗有效期非法');
  return { date, drug, validity };
}

function sortDescByDate<T extends { date: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** 拼装宠物主页 URL：站点域名优先，否则用请求 Host 推断，一律 https。 */
function buildPetUrl(c: Context, siteDomain: string | undefined, id: string): string {
  let host = siteDomain?.trim();
  if (!host) {
    host = c.req.header('host') ?? new URL(c.req.url).host;
  }
  const base = /^https?:\/\//i.test(host) ? host.replace(/^http:/i, 'https:') : `https://${host}`;
  return `${base.replace(/\/+$/, '')}/${id}`;
}

/** 访客可见的宠物视图：联系方式按场景过滤，隐藏渠道字段不出现。 */
function buildPublicPet(pet: Pet, nowMs: number): Json {
  const scenario = pet.lost?.isLost ? 'lost' : 'daily';
  const contacts = getVisibleContacts(pet.contact, scenario);
  const nowIso = isoDateFromMs(nowMs);
  const deworming = pet.deworming ?? [];
  const rabies = pet.vaccinations?.rabies ?? [];
  const dewormingDates = [
    getLatestInternalRecord(deworming)?.date,
    getLatestExternalRecord(deworming)?.date
  ];
  return {
    id: pet.id,
    name: pet.name,
    species: pet.species,
    sex: pet.sex,
    birth: pet.birth,
    neutered: pet.neutered,
    reproduction: pet.reproduction,
    lost: pet.lost?.isLost
      ? { isLost: true, lostAt: pet.lost.lostAt, lostLocation: pet.lost.lostLocation }
      : { isLost: false },
    photo: pet.photo,
    deworming,
    vaccinations: pet.vaccinations ?? { rabies: [] },
    contacts,
    derived: {
      nameColor: getNameColor({
        isLost: Boolean(pet.lost?.isLost),
        hasRabiesRecord: rabies.length > 0,
        dewormingDates,
        now: nowIso
      }),
      dewormingStatus: computeDewormingStatus(deworming, nowIso),
      vaccinationStatus: computeVaccinationStatus({
        rabies,
        triple: pet.vaccinations?.triple,
        now: nowIso
      })
    }
  };
}

interface ExportJson {
  version: number;
  exportedAt: string;
  pets: Pet[];
}

/** 面向公众的站点设置（默认值已填充，向后兼容老实例）。 */
interface PublicSiteSettings {
  siteName: string;
  themeColor: string;
  slogan: string;
  hasHomeImage: boolean;
}

function resolveThemeColor(value: string | undefined): string {
  return value && HEX_COLOR_RE.test(value) ? value.toLowerCase() : DEFAULT_THEME_COLOR;
}

/** 从设置中解析出「生效中」的站点外观配置，缺省回退默认值。 */
function resolveSiteSettings(settings: Settings | null): PublicSiteSettings {
  return {
    siteName: settings?.siteName?.trim() || DEFAULT_SITE_NAME,
    themeColor: resolveThemeColor(settings?.themeColor),
    slogan: settings?.slogan?.trim() || DEFAULT_SLOGAN,
    hasHomeImage: Boolean(settings?.homeImage)
  };
}

export function createApp(deps: AppDeps): Hono {
  const storage = deps.storage;
  const config = deps.config ?? {};
  const now = config.now ?? (() => Date.now());
  const authAlgo: AuthAlgo = config.authAlgo ?? 'bcrypt';
  const ttl = config.sessionTtlSeconds ?? DEFAULT_SESSION_TTL_SECONDS;

  const app = new Hono();

  app.onError((err, c) => {
    if (err instanceof ApiError) return jsonError(c, err.status, err.code, err.message);
    // 未预料的错误：不泄露内部细节
    return jsonError(c, 500, 'INTERNAL', '服务器内部错误');
  });

  app.use('*', async (c, next) => {
    await next();
    c.res?.headers?.set('Cache-Control', 'no-store');
  });

  // ---------- 基础 ----------
  app.get('/health', (c) => jsonOk(c, { ok: true, name: 'catinfo-lite' }));

  // ---------- 设置向导 ----------
  async function isInitialized(): Promise<boolean> {
    const settings = await storage.getSettings();
    return Boolean(settings?.wizardCompleted);
  }

  app.get('/api/setup/state', async (c) => {
    const settings = await storage.getSettings();
    return jsonOk(c, {
      initialized: Boolean(settings?.wizardCompleted),
      storageBackend: settings?.storageBackend ?? null
    });
  });

  app.post('/api/setup/submit', async (c) => {
    if (await isInitialized()) fail(409, 'CONFLICT', '设置向导已完成，无法再次提交');
    const body = await readJson(c);

    const deployment = body.deployment;
    if (deployment !== 'server' && deployment !== 'serverless') {
      fail(400, 'BAD_REQUEST', '部署方式必须为 server 或 serverless');
    }
    const backend = body.storageBackend;
    if (typeof backend !== 'string' || !ALLOWED_BACKENDS.includes(backend as StorageBackend)) {
      fail(400, 'BAD_REQUEST', '存储后端必须是 local/d1/kv/r2 之一');
    }
    if (deployment === 'server' && backend !== 'local') {
      fail(400, 'BAD_REQUEST', '服务器部署的存储后端只能是 local');
    }
    if (deployment === 'serverless' && backend === 'local') {
      fail(400, 'BAD_REQUEST', 'serverless 部署不能使用本地存储');
    }
    const adminPath = validateAdminPath(body.adminPath);
    const password = body.password;
    if (typeof password !== 'string' || password.trim() === '') {
      fail(400, 'BAD_REQUEST', '后台密码不能为空');
    }
    const siteDomain = asString(body.siteDomain)?.trim() || undefined;

    const passwordHash = await hashPassword(password, authAlgo);
    const settings: Settings = {
      adminPath,
      passwordHash,
      storageBackend: backend as StorageBackend,
      wizardCompleted: true,
      ...(siteDomain ? { siteDomain } : {})
    };
    await storage.saveSettings(settings);
    return jsonOk(c, { ok: true, adminPath, storageBackend: settings.storageBackend });
  });

  app.post('/api/setup/import', async (c) => {
    if (await isInitialized()) fail(409, 'CONFLICT', '设置向导已完成，无法再导入');
    const body = await readJson(c);
    const data = asObject(body.data);
    if (!data || !Array.isArray(data.pets)) fail(400, 'BAD_REQUEST', '导入数据缺少 pets');
    const pets = data.pets as Pet[];
    const photos = Array.isArray(body.photos) ? body.photos : [];

    // 冲突检测
    for (const pet of pets) {
      if (typeof pet?.id !== 'string') fail(400, 'BAD_REQUEST', '导入数据中存在非法宠物 id');
      if (await storage.getPet(pet.id)) {
        fail(409, 'CONFLICT', `宠物 id 冲突：${pet.id}`);
      }
    }

    // 先落宠物
    for (const pet of pets) {
      const normalized: Pet = { ...pet, status: pet.photo ? 'active' : 'draft' };
      await storage.createPet(normalized);
    }

    // 再落照片（filename 去扩展名 = 宠物 id = 存储 key）
    let importedPhotos = 0;
    for (const raw of photos) {
      const p = asObject(raw);
      if (!p) continue;
      const filename = asString(p.filename);
      const contentType = asString(p.contentType);
      const base64 = asString(p.base64);
      if (!filename || !contentType || typeof base64 !== 'string') continue;
      const key = filename.replace(/\.[^./\\]+$/, '').split(/[\\/]/).pop();
      if (!key) continue;
      const pet = await storage.getPet(key);
      if (!pet) continue;
      const bytes = base64ToBytes(base64);
      await storage.putPhoto(key, bytes, contentType);
      await storage.updatePet({
        ...pet,
        photo: {
          key,
          mimeType: contentType as 'image/jpeg' | 'image/png',
          sizeBytes: bytes.length
        },
        status: 'active'
      });
      importedPhotos += 1;
    }

    return jsonOk(c, { ok: true, imported: { pets: pets.length, photos: importedPhotos } });
  });

  // ---------- 登录 ----------
  app.post('/api/admin/login', async (c) => {
    const settings = await storage.getSettings();
    if (!settings) fail(401, 'UNAUTHORIZED', '站点尚未初始化');
    const body = await readJson(c);
    const password = body.password;
    if (typeof password !== 'string' || password === '') {
      fail(400, 'BAD_REQUEST', '密码不能为空');
    }
    const ok = await verifyPassword(password, settings.passwordHash);
    if (!ok) fail(401, 'UNAUTHORIZED', '密码错误');
    const token = await signToken(settings.passwordHash, now(), ttl);
    return jsonOk(c, { token, expiresIn: ttl });
  });

  // ---------- 鉴权中间件（仅保护 /api/admin/pets*） ----------
  const requireAuth: MiddlewareHandler = async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const m = /^Bearer\s+(.+)$/i.exec(header);
    if (!m) fail(401, 'UNAUTHORIZED', '缺少登录令牌');
    const settings = await storage.getSettings();
    if (!settings) fail(401, 'UNAUTHORIZED', '站点尚未初始化');
    const payload = await verifyToken(m[1], settings.passwordHash, now());
    if (!payload) fail(401, 'UNAUTHORIZED', '令牌无效或已过期');
    await next();
  };
  app.use('/api/admin/pets', requireAuth);
  app.use('/api/admin/pets/*', requireAuth);
  app.use('/api/admin/settings', requireAuth);
  app.use('/api/admin/settings/*', requireAuth);

  async function loadPet(id: string): Promise<Pet> {
    const pet = await storage.getPet(id);
    if (!pet) fail(404, 'NOT_FOUND', `宠物 ${id} 不存在`);
    return pet;
  }

  async function savePet(pet: Pet): Promise<Pet> {
    const updated: Pet = { ...pet, status: pet.photo ? 'active' : 'draft', updatedAt: isoTimestampFromMs(now()) };
    await storage.updatePet(updated);
    return updated;
  }

  // ---------- 管理：宠物列表 / 新建 ----------
  app.get('/api/admin/pets', async (c) => {
    const pets = await storage.listPets();
    const list = pets
      .slice()
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((p) => ({ id: p.id, name: p.name }));
    return jsonOk(c, { pets: list });
  });

  // 管理：读取单只宠物完整数据（含未公开联系方式），供后台编辑页
  app.get('/api/admin/pets/:id', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    return jsonOk(c, { pet });
  });

  app.post('/api/admin/pets', async (c) => {
    const body = await readJson(c);
    const species = body.species;
    if (species !== 'cat' && species !== 'dog') {
      fail(400, 'BAD_REQUEST', '物种必须为 cat 或 dog');
    }
    const name = asString(body.name)?.trim();
    if (!name) fail(400, 'BAD_REQUEST', '宠物姓名不能为空');

    const sex = body.sex;
    if (sex !== 'male' && sex !== 'female') {
      fail(400, 'BAD_REQUEST', '性别必须为 male 或 female');
    }

    const existing = (await storage.listPets()).map((p) => p.id);
    let id: string;
    const rawId = asString(body.id)?.trim() ?? '';
    if (rawId === '') {
      id = generateRandomId(existing);
    } else {
      const check = validateNewId(rawId, existing);
      if (!check.valid) {
        if (check.reason === 'duplicate') fail(409, 'CONFLICT', `宠物 id 已存在：${check.normalized ?? rawId}`);
        if (check.reason === 'reserved') fail(400, 'BAD_REQUEST', 'id 000 为系统保留，不可使用');
        fail(400, 'BAD_REQUEST', '宠物 id 必须为合法 3 位数字');
      }
      id = check.normalized as string;
    }

    const d = new Date(now());
    const pet: Pet = {
      id,
      name,
      species,
      sex,
      birth: { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, estimated: false },
      neutered: { neutered: false },
      ...(sex === 'female' ? { reproduction: { status: 'unknown' as const } } : {}),
      lost: { isLost: false },
      status: 'draft',
      createdAt: isoTimestampFromMs(now()),
      updatedAt: isoTimestampFromMs(now())
    };
    await storage.createPet(pet);
    return jsonOk(c, { pet }, 201);
  });

  // ---------- 管理：编辑姓名 ----------
  app.patch('/api/admin/pets/:id', async (c) => {
    const id = c.req.param('id');
    const pet = await loadPet(id);
    const body = await readJson(c);
    if (body.species !== undefined && body.species !== pet.species) {
      fail(400, 'BAD_REQUEST', '物种创建后不可修改');
    }
    if (body.sex !== undefined && body.sex !== pet.sex) {
      fail(400, 'BAD_REQUEST', '性别创建后不可修改');
    }
    if (body.id !== undefined && body.id !== pet.id) {
      fail(400, 'BAD_REQUEST', '宠物 id 不可修改');
    }
    if (body.name !== undefined) {
      const name = asString(body.name)?.trim();
      if (!name) fail(400, 'BAD_REQUEST', '宠物姓名不能为空');
      pet.name = name;
    }
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：删除 ----------
  app.delete('/api/admin/pets/:id', async (c) => {
    const id = c.req.param('id');
    await loadPet(id);
    await storage.deletePet(id);
    return jsonOk(c, { ok: true });
  });

  // ---------- 管理：上传照片 ── 建档完成 ----------
  app.put('/api/admin/pets/:id/photo', async (c) => {
    const id = c.req.param('id');
    const pet = await loadPet(id);

    const contentType = c.req.header('content-type') ?? '';
    let bytes: Uint8Array;
    let mime: string;
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.parseBody();
      const file = form['photo'] ?? form['file'];
      if (!(file instanceof File)) fail(400, 'BAD_REQUEST', '缺少照片文件');
      bytes = new Uint8Array(await file.arrayBuffer());
      mime = file.type;
    } else {
      const body = await readJson(c);
      const base64 = asString(body.base64);
      const ct = asString(body.contentType);
      if (!base64 || !ct) fail(400, 'BAD_REQUEST', '缺少照片数据（base64/contentType）');
      bytes = base64ToBytes(base64);
      mime = ct;
    }

    if (!ALLOWED_MIME.has(mime)) fail(400, 'BAD_REQUEST', '仅支持 image/jpeg 与 image/png');
    if (bytes.length > MAX_UPLOAD_BYTES) fail(400, 'BAD_REQUEST', '照片大小超过 5MB 上限');

    const info = getImageInfo(bytes);
    if (!info) fail(400, 'BAD_REQUEST', '无法识别图片尺寸');
    if (!isThreeByFour(info.width, info.height)) fail(400, 'BAD_REQUEST', '照片比例必须为 3:4');

    await storage.putPhoto(pet.id, bytes, mime);
    const saved = await savePet({
      ...pet,
      photo: {
        key: pet.id,
        mimeType: mime as 'image/jpeg' | 'image/png',
        sizeBytes: bytes.length,
        width: info.width,
        height: info.height
      }
    });
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：出生日期 ----------
  app.put('/api/admin/pets/:id/birth', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    const year = body.year;
    const month = body.month;
    if (typeof year !== 'number' || !Number.isInteger(year) || year < 1900 || year > 3000) {
      fail(400, 'BAD_REQUEST', '出生年份非法');
    }
    if (typeof month !== 'number' || !Number.isInteger(month) || month < 1 || month > 12) {
      fail(400, 'BAD_REQUEST', '出生月份非法');
    }
    pet.birth = { year, month, estimated: body.estimated === true };
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：绝育 ----------
  app.put('/api/admin/pets/:id/neuter', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    if (typeof body.neutered !== 'boolean') fail(400, 'BAD_REQUEST', 'neutered 必须为布尔值');
    if (body.neutered) {
      const date = asObject(body.date);
      if (!date) fail(400, 'BAD_REQUEST', '已绝育时绝育时间必填');
      const year = date.year;
      const month = date.month;
      if (typeof year !== 'number' || typeof month !== 'number' || month < 1 || month > 12) {
        fail(400, 'BAD_REQUEST', '绝育时间必须包含合法的 year/month');
      }
      const hospital = asString(body.hospital)?.trim();
      if (!hospital) fail(400, 'BAD_REQUEST', '已绝育时绝育医院必填');
      pet.neutered = { neutered: true, date: { year, month }, hospital };
    } else {
      pet.neutered = { neutered: false };
    }
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：母猫怀孕 / 绝育扩展状态 ----------
  app.put('/api/admin/pets/:id/reproduction', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    if (pet.sex !== 'female') fail(400, 'BAD_REQUEST', '仅母猫支持设置怀孕状态');
    const body = await readJson(c);
    const status = body.status;
    if (
      status !== 'sterilized' &&
      status !== 'intact' &&
      status !== 'pregnant' &&
      status !== 'unknown'
    ) {
      fail(400, 'BAD_REQUEST', '怀孕状态必须为 sterilized/intact/pregnant/unknown');
    }

    const info: ReproductiveInfo = { status };
    if (status === 'sterilized') {
      const nd = asObject(body.neuterDate);
      const year = nd?.year;
      const month = nd?.month;
      if (
        typeof year !== 'number' ||
        !Number.isInteger(year) ||
        typeof month !== 'number' ||
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12
      ) {
        fail(400, 'BAD_REQUEST', '已绝育时绝育时间必须包含合法的 year/month');
      }
      const hospital = asString(body.neuterHospital)?.trim();
      if (!hospital) fail(400, 'BAD_REQUEST', '已绝育时绝育医院必填');
      info.neuterDate = { year, month };
      info.neuterHospital = hospital;
      pet.neutered = { neutered: true, date: { year, month }, hospital };
    } else if (status === 'intact') {
      if (body.birthCount !== undefined && body.birthCount !== null) {
        const birthCount = body.birthCount;
        if (typeof birthCount !== 'number' || !Number.isInteger(birthCount) || birthCount < 0) {
          fail(400, 'BAD_REQUEST', '生育次数必须为非负整数');
        }
        info.birthCount = birthCount;
      }
      if (body.birthCountEstimated !== undefined) {
        info.birthCountEstimated = body.birthCountEstimated === true;
      }
      pet.neutered = { neutered: false };
    } else if (status === 'pregnant') {
      const pregnancyDate = asString(body.pregnancyDate);
      if (!pregnancyDate || !isValidIsoDate(pregnancyDate)) {
        fail(400, 'BAD_REQUEST', '怀孕日期必须为合法的 YYYY-MM-DD');
      }
      info.pregnancyDate = pregnancyDate;
      if (body.pregnancyDateEstimated !== undefined) {
        info.pregnancyDateEstimated = body.pregnancyDateEstimated === true;
      }
      pet.neutered = { neutered: false };
    } else {
      pet.neutered = { neutered: false };
    }
    pet.reproduction = info;
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：驱虫（内驱/外驱各一条） ----------
  app.put('/api/admin/pets/:id/deworming', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    const records: DewormingRecord[] = Array.isArray(pet.deworming) ? [...pet.deworming] : [];

    const replaceKind = (kind: 'internal' | 'external', rec: DewormingRecord) => {
      const idx = records.findIndex((r) => r.kind === kind);
      if (idx >= 0) records[idx] = rec;
      else records.push(rec);
    };

    if (body.internal !== undefined && body.internal !== null) {
      replaceKind('internal', parseDewormingRecord(body.internal, 'internal'));
    }
    if (body.external !== undefined && body.external !== null) {
      replaceKind('external', parseDewormingRecord(body.external, 'external'));
    }
    pet.deworming = records;
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：疫苗（追加记录，各保留最近 4 条） ----------
  app.put('/api/admin/pets/:id/vaccinations', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    const vaccinations: VaccinationSet = pet.vaccinations
      ? { rabies: [...pet.vaccinations.rabies], triple: pet.vaccinations.triple }
      : { rabies: [] };

    if (body.rabies !== undefined) {
      if (!Array.isArray(body.rabies)) fail(400, 'BAD_REQUEST', 'rabies 必须为数组');
      const added = body.rabies.map((r) => parseVaccinationRecord(r));
      if (body.rabiesReplaceLatest === true && vaccinations.rabies.length > 0 && added.length > 0) {
        // 覆盖「日期最新」的那一条，记录条数不变
        const idx = vaccinations.rabies.reduce(
          (best, r, i, arr) => (arr[best].date < r.date ? i : best),
          0
        );
        const next = [...vaccinations.rabies];
        next[idx] = added[0];
        vaccinations.rabies = sortDescByDate(next).slice(0, 4);
      } else {
        vaccinations.rabies = sortDescByDate([...vaccinations.rabies, ...added]).slice(0, 4);
      }
    }

    if (body.triple !== undefined) {
      const t = asObject(body.triple);
      if (!t) fail(400, 'BAD_REQUEST', 'triple 必须为对象');
      let version: TripleVersion;
      if (vaccinations.triple) {
        version = vaccinations.triple.version;
        if (t.version !== undefined && t.version !== version) {
          fail(400, 'BAD_REQUEST', '猫三联针次版本创建后不可修改');
        }
      } else {
        if (!isTripleVersion(t.version)) {
          fail(400, 'BAD_REQUEST', '猫三联需选择有效针次版本（1/2/3）');
        }
        version = t.version;
      }
      const prev = vaccinations.triple;
      const existing = prev?.records ?? [];
      const added = Array.isArray(t.records)
        ? t.records.map((r) => parseVaccinationRecord(r))
        : [];
      let all: VaccinationRecord[];
      let cumulative: number;
      if (body.tripleReplaceLatest === true && existing.length > 0 && added.length > 0) {
        // 覆盖「日期最新」的那一条；累计针数不变，完成日期已固化则保持，否则重算
        const idx = existing.reduce((best, r, i, arr) => (arr[best].date < r.date ? i : best), 0);
        const next = [...existing];
        next[idx] = added[0];
        all = next;
        cumulative = prev?.cumulativeDoses ?? existing.length;
      } else {
        all = [...existing, ...added];
        cumulative = (prev?.cumulativeDoses ?? 0) + added.length;
      }
      let completionDate = prev?.completionDate;
      if (completionDate === undefined) {
        completionDate = deriveTripleCompletionDate(version, all.map((r) => r.date));
      }
      const triple: CatTripleInfo = {
        version,
        records: sortDescByDate(all).slice(0, 4),
        cumulativeDoses: cumulative,
        ...(completionDate ? { completionDate } : {})
      };
      vaccinations.triple = triple;
    }

    pet.vaccinations = vaccinations;
    const saved = await savePet(pet);
    return jsonOk(c, {
      pet: saved,
      tripleProgress: computeTripleProgress(saved.vaccinations?.triple)
    });
  });

  // ---------- 管理：联系方式 ----------
  app.put('/api/admin/pets/:id/contact', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    const daily = asObject(body.daily);
    const lost = asObject(body.lost);

    const makeChannel = (
      value: unknown,
      name: 'phone' | 'qq' | 'wechat'
    ): ContactChannel | undefined => {
      const str = asString(value)?.trim();
      if (!str) return undefined;
      return {
        value: str,
        dailyPublic: daily?.[name] === true,
        lostPublic: lost?.[name] === true
      };
    };

    const phoneVal = asString(body.phone)?.trim();
    if (phoneVal && !isValidPhone(phoneVal)) fail(400, 'BAD_REQUEST', '手机号格式不正确（应为 11 位）');
    const qqVal = asString(body.qq)?.trim();
    if (qqVal && !isValidQQ(qqVal)) fail(400, 'BAD_REQUEST', 'QQ 号格式不正确（应为 5~12 位数字）');

    const contact: Contact = {};
    const phone = makeChannel(body.phone, 'phone');
    if (phone) contact.phone = phone;
    const qq = makeChannel(body.qq, 'qq');
    if (qq) contact.qq = qq;
    const wechat = makeChannel(body.wechatPayload, 'wechat');
    if (wechat) contact.wechat = wechat;

    pet.contact = contact;
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：走失标记 / 取消 ----------
  app.post('/api/admin/pets/:id/lost', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const body = await readJson(c);
    const date = asString(body.date);
    const place = asString(body.place);
    if (!date || !isValidIsoDate(date)) fail(400, 'BAD_REQUEST', '走失日期必须为合法的 YYYY-MM-DD');
    if (place === undefined) fail(400, 'BAD_REQUEST', '走失地点必须为字符串');
    pet.lost = { isLost: true, lostAt: date, lostLocation: place };
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  app.delete('/api/admin/pets/:id/lost', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    pet.lost = { isLost: false };
    const saved = await savePet(pet);
    return jsonOk(c, { pet: saved });
  });

  // ---------- 管理：二维码 PNG ----------
  app.get('/api/admin/pets/:id/qr', async (c) => {
    const pet = await loadPet(c.req.param('id'));
    const settings = await storage.getSettings();
    const url = buildPetUrl(c, settings?.siteDomain, pet.id);
    const png = await QRCode.toBuffer(url, { type: 'png', margin: 1, width: 320 });
    return new Response(png as unknown as BodyInit, {
      status: 200,
      headers: { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }
    });
  });

  // ---------- 管理：站点设置 ----------
  app.get('/api/admin/settings', async (c) => {
    const settings = await storage.getSettings();
    return jsonOk(c, resolveSiteSettings(settings));
  });

  app.put('/api/admin/settings', async (c) => {
    const settings = await storage.getSettings();
    if (!settings) fail(400, 'BAD_REQUEST', '站点尚未初始化');
    const body = await readJson(c);
    const next: Settings = { ...settings };

    if (body.siteName !== undefined) {
      const name = asString(body.siteName)?.trim();
      if (!name) fail(400, 'BAD_REQUEST', '站点名称不能为空');
      if ([...name].length > SITE_NAME_MAX_LENGTH) {
        fail(400, 'BAD_REQUEST', `站点名称不能超过 ${SITE_NAME_MAX_LENGTH} 个字符`);
      }
      next.siteName = name;
    }

    if (body.themeColor !== undefined) {
      const color = asString(body.themeColor)?.trim();
      if (!color || !HEX_COLOR_RE.test(color)) {
        fail(400, 'BAD_REQUEST', '主题色必须为 #rrggbb 格式');
      }
      next.themeColor = color.toLowerCase();
    }

    if (body.slogan !== undefined) {
      const raw = asString(body.slogan) ?? '';
      if ([...raw].length > SLOGAN_MAX_LENGTH) {
        fail(400, 'BAD_REQUEST', `主页标语不能超过 ${SLOGAN_MAX_LENGTH} 个字符`);
      }
      const slogan = raw.trim();
      if (slogan) next.slogan = slogan;
      else delete next.slogan;
    }

    await storage.saveSettings(next);
    return jsonOk(c, resolveSiteSettings(next));
  });

  app.put('/api/admin/settings/home-image', async (c) => {
    const settings = await storage.getSettings();
    if (!settings) fail(400, 'BAD_REQUEST', '站点尚未初始化');

    const contentType = c.req.header('content-type') ?? '';
    let bytes: Uint8Array;
    let mime: string;
    if (contentType.includes('multipart/form-data')) {
      const form = await c.req.parseBody();
      const file = form['image'] ?? form['file'] ?? form['photo'];
      if (!(file instanceof File)) fail(400, 'BAD_REQUEST', '缺少图片文件');
      bytes = new Uint8Array(await file.arrayBuffer());
      mime = file.type;
    } else {
      const body = await readJson(c);
      const base64 = asString(body.base64);
      const ct = asString(body.contentType);
      if (!base64 || !ct) fail(400, 'BAD_REQUEST', '缺少图片数据（base64/contentType）');
      bytes = base64ToBytes(base64);
      mime = ct;
    }

    if (!ALLOWED_MIME.has(mime)) fail(400, 'BAD_REQUEST', '仅支持 image/jpeg 与 image/png');
    if (bytes.length > MAX_SITE_IMAGE_BYTES) fail(400, 'BAD_REQUEST', '图片大小超过 5MB 上限');
    const info = getImageInfo(bytes);
    if (!info) fail(400, 'BAD_REQUEST', '无法识别图片尺寸');

    await storage.putSiteImage(bytes, mime);
    const next: Settings = {
      ...settings,
      homeImage: { mimeType: mime as 'image/jpeg' | 'image/png', sizeBytes: bytes.length }
    };
    await storage.saveSettings(next);
    return jsonOk(c, resolveSiteSettings(next));
  });

  app.delete('/api/admin/settings/home-image', async (c) => {
    const settings = await storage.getSettings();
    if (!settings) fail(400, 'BAD_REQUEST', '站点尚未初始化');
    await storage.deleteSiteImage();
    const next: Settings = { ...settings };
    delete next.homeImage;
    await storage.saveSettings(next);
    return jsonOk(c, resolveSiteSettings(next));
  });

  // 公开只读元信息：前端用于判断是否需向导、后台路径、站点域名（不含任何秘密）
  app.get('/api/public/meta', async (c) => {
    const settings = await storage.getSettings();
    return jsonOk(c, {
      initialized: Boolean(settings?.wizardCompleted),
      adminPath: settings?.adminPath ?? null,
      siteDomain: settings?.siteDomain ?? null
    });
  });

  // 公开站点设置：主题色 / 站点名 / 标语 / 是否有主页图片（默认值已填充）
  app.get('/api/public/settings', async (c) => {
    const settings = await storage.getSettings();
    return jsonOk(c, resolveSiteSettings(settings));
  });

  // 公开主页图片（未设置时 404，前端回退默认展示）
  app.get('/api/public/site/home-image', async (c) => {
    const image = await storage.getSiteImage();
    if (!image) fail(404, 'NOT_FOUND', '未设置主页图片');
    const etag = `"site-home-${image.sizeBytes}"`;
    const ifNone = c.req.header('if-none-match');
    if (ifNone && ifNone === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'no-store' } });
    }
    return new Response(image.bytes as unknown as BodyInit, {
      status: 200,
      headers: { 'Content-Type': image.mimeType, ETag: etag, 'Cache-Control': 'no-store' }
    });
  });

  // ---------- 访客接口 ----------
  app.get('/api/public/pets/:id', async (c) => {
    const raw = c.req.param('id');
    const id = normalizeVisitorId(raw);
    if (!id) fail(400, 'BAD_REQUEST', '宠物 id 必须为 1~3 位数字');
    const pet = await storage.getPet(id);
    if (!pet || !isProfileComplete(pet)) {
      fail(404, 'NOT_FOUND', `未找到宠物 ${id}`);
    }
    return jsonOk(c, buildPublicPet(pet, now()));
  });

  app.get('/api/public/pets/:id/photo', async (c) => {
    const raw = c.req.param('id');
    const id = normalizeVisitorId(raw);
    if (!id) fail(400, 'BAD_REQUEST', '宠物 id 必须为 1~3 位数字');
    const pet = await storage.getPet(id);
    if (!pet || !pet.photo) fail(404, 'NOT_FOUND', `未找到宠物 ${id}`);
    const stored = await storage.getPhoto(pet.photo.key);
    if (!stored) fail(404, 'NOT_FOUND', '照片不存在');
    const etag = `"${stored.ref.key}-${stored.ref.sizeBytes}"`;
    const ifNone = c.req.header('if-none-match');
    if (ifNone && ifNone === etag) {
      return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': 'no-store' } });
    }
    return new Response(stored.bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': stored.ref.mimeType,
        ETag: etag,
        'Cache-Control': 'no-store'
      }
    });
  });

  // 未匹配的 /api 请求统一 404 JSON
  app.all('/api/*', (c) => jsonError(c, 404, 'NOT_FOUND', `接口不存在：${c.req.path}`));

  // ---------- 导出暗号 ----------
  async function collectExport(): Promise<{ zip: Uint8Array; data: ExportJson }> {
    const pets = await storage.listPets();
    const files: Record<string, Uint8Array> = {};
    for (const pet of pets) {
      if (!pet.photo) continue;
      const stored = await storage.getPhoto(pet.photo.key);
      if (!stored) continue;
      const ext = stored.ref.mimeType === 'image/png' ? 'png' : 'jpg';
      files[`photos/${pet.id}.${ext}`] = stored.bytes;
    }
    const data: ExportJson = { version: 1, exportedAt: isoTimestampFromMs(now()), pets };
    files['data.json'] = strToU8(JSON.stringify(data, null, 2));
    // level 0 = store（不压缩，节省 Workers CPU）
    const zip = zipSync(files, { level: 0 });
    return { zip, data };
  }

  async function serverSecretPaths(
    root: string,
    uuid: string
  ): Promise<{ jsonFile: string; zipDir: string } | null> {
    const path = await import('node:path');
    const fsp = await import('node:fs/promises');
    const jsonFile = path.join(root, `${uuid}.json`);
    const zipDir = path.join(root, uuid);
    try {
      const js = await fsp.stat(jsonFile);
      const zd = await fsp.stat(zipDir);
      if (js.isFile() && zd.isDirectory()) return { jsonFile, zipDir };
    } catch {
      /* 缺一即不触发 */
    }
    return null;
  }

  async function atomicWriteFile(target: string, bytes: Uint8Array): Promise<void> {
    const path = await import('node:path');
    const fsp = await import('node:fs/promises');
    const tmp = path.join(
      path.dirname(target),
      `.tmp-${path.basename(target)}-${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    await fsp.writeFile(tmp, bytes);
    await fsp.rename(tmp, target);
  }

  function spaResponse(c: Context): Response {
    return c.html(
      '<!doctype html><html><head><meta charset="utf-8"><title>catinfo lite</title></head>' +
        '<body><div id="app">catinfo lite</div></body></html>',
      200,
      { 'Cache-Control': 'no-store' }
    );
  }

  app.get('/:uuid', async (c) => {
    const uuid = c.req.param('uuid');
    // 路径穿越守卫：uuid 仅允许字母/数字/下划线/连字符（1~128），其余（含 / 与 ..）一律按普通 SPA 路由处理
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(uuid)) {
      return spaResponse(c);
    }
    // serverless：环境变量 EXPORT_UUID 匹配即导出 ZIP
    if (config.exportUuid && config.exportUuid === uuid) {
      const { zip } = await collectExport();
      return new Response(zip as unknown as BodyInit, {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': 'attachment; filename="catinfo-export.zip"',
          'Cache-Control': 'no-store'
        }
      });
    }
    // 服务器部署：根目录同时存在 <uuid>.json 文件与 <uuid> 文件夹才触发
    if (config.rootDir) {
      const paths = await serverSecretPaths(config.rootDir, uuid);
      if (paths) {
        const path = await import('node:path');
        const fsp = await import('node:fs/promises');
        const { zip, data } = await collectExport();
        try {
          await atomicWriteFile(paths.jsonFile, new TextEncoder().encode(JSON.stringify(data, null, 2)));
          await atomicWriteFile(path.join(paths.zipDir, 'catinfo-export.zip'), zip);
        } catch {
          return c.json({ error: { code: 'EXPORT_WRITE_FAILED', message: '导出写入失败' } }, 500);
        }
        return c.html(
          '<!doctype html><html><body><p>导出完成，请登录服务器取用。</p></body></html>',
          200,
          { 'Cache-Control': 'no-store' }
        );
      }
    }
    // 未匹配 → 普通 SPA 路由
    return spaResponse(c);
  });

  // 非 /api 的兜底：交给 SPA 占位
  app.get('*', (c) => spaResponse(c));

  return app;
}

export default createApp;
