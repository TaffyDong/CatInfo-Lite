/**
 * Cloudflare D1 存储实现骨架（REQUIREMENTS.md §2.3 / §6.1 / §6.5）。
 * - 使用 `D1Database` 绑定类型；
 * - 全部使用参数化 SQL 防注入；
 * - 照片以 BLOB 存储，单值必须 ≤ 2MB（D1 硬限制）。
 * 表结构见 server/d1/schema.sql（由部署侧迁移创建）。
 */
import type { D1Database } from '@cloudflare/workers-types';
import type { Pet, Settings } from '@catinfo/shared';
import type {
  ExportBundle,
  ExportPhoto,
  PhotoRef,
  SiteImage,
  Storage,
  StoredPhoto
} from './types';
import { MAX_PHOTO_BYTES } from './types';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

export class D1Storage implements Storage {
  constructor(private readonly db: D1Database) {}

  /** 表结构由 d1/schema.sql 预先创建，这里不做建表。 */
  async init(): Promise<void> {
    /* no-op */
  }

  // ---- 配置 ----
  async getSettings(): Promise<Settings | null> {
    const row = await this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .bind('singleton')
      .first<{ value: string }>();
    return row ? (JSON.parse(row.value) as Settings) : null;
  }

  async saveSettings(settings: Settings): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .bind('singleton', JSON.stringify(settings))
      .run();
  }

  async clearSettings(): Promise<void> {
    await this.db.prepare('DELETE FROM settings WHERE key = ?').bind('singleton').run();
  }

  // ---- 宠物 CRUD ----
  async listPets(): Promise<Pet[]> {
    const { results } = await this.db
      .prepare('SELECT data FROM pets ORDER BY id ASC')
      .all<{ data: string }>();
    return results.map((r) => JSON.parse(r.data) as Pet);
  }

  async getPet(id: string): Promise<Pet | null> {
    const row = await this.db
      .prepare('SELECT data FROM pets WHERE id = ?')
      .bind(id)
      .first<{ data: string }>();
    return row ? (JSON.parse(row.data) as Pet) : null;
  }

  async createPet(pet: Pet): Promise<void> {
    await this.db
      .prepare('INSERT INTO pets (id, species, data) VALUES (?, ?, ?)')
      .bind(pet.id, pet.species, JSON.stringify(pet))
      .run();
  }

  async updatePet(pet: Pet): Promise<void> {
    await this.db
      .prepare('UPDATE pets SET species = ?, data = ?, updated_at = datetime(\'now\') WHERE id = ?')
      .bind(pet.species, JSON.stringify(pet), pet.id)
      .run();
  }

  async deletePet(id: string): Promise<void> {
    await this.db.prepare('DELETE FROM photos WHERE pet_id = ?').bind(id).run();
    await this.db.prepare('DELETE FROM pets WHERE id = ?').bind(id).run();
  }

  // ---- 照片 ----
  async getPhoto(key: string): Promise<StoredPhoto | null> {
    const row = await this.db
      .prepare('SELECT id, mime_type, data FROM photos WHERE id = ?')
      .bind(key)
      .first<{ id: string; mime_type: string; data: ArrayBuffer }>();
    if (!row) return null;
    const bytes = new Uint8Array(row.data);
    return { ref: { key: row.id, mimeType: row.mime_type, sizeBytes: bytes.byteLength }, bytes };
  }

  async putPhoto(key: string, bytes: Uint8Array, mimeType: string): Promise<PhotoRef> {
    if (bytes.byteLength > MAX_PHOTO_BYTES) {
      throw new Error('照片超过 2MB 上限');
    }
    await this.db
      .prepare(
        'INSERT INTO photos (id, pet_id, mime_type, size_bytes, data) VALUES (?, ?, ?, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, data = excluded.data'
      )
      .bind(key, key, mimeType, bytes.byteLength, bytes)
      .run();
    return { key, mimeType, sizeBytes: bytes.byteLength };
  }

  async deletePhoto(key: string): Promise<void> {
    await this.db.prepare('DELETE FROM photos WHERE id = ?').bind(key).run();
  }

  // ---- 站点图片（主页自定义图片，存于独立的 site_assets 表，单例） ----
  async getSiteImage(): Promise<SiteImage | null> {
    const row = await this.db
      .prepare('SELECT mime_type, data FROM site_assets WHERE id = ?')
      .bind('singleton')
      .first<{ mime_type: string; data: ArrayBuffer }>();
    if (!row) return null;
    const bytes = new Uint8Array(row.data);
    return { bytes, mimeType: row.mime_type, sizeBytes: bytes.byteLength };
  }

  async putSiteImage(bytes: Uint8Array, mimeType: string): Promise<void> {
    await this.db
      .prepare(
        'INSERT INTO site_assets (id, mime_type, size_bytes, data) VALUES (?, ?, ?, ?) ' +
          'ON CONFLICT(id) DO UPDATE SET mime_type = excluded.mime_type, size_bytes = excluded.size_bytes, data = excluded.data'
      )
      .bind('singleton', mimeType, bytes.byteLength, bytes)
      .run();
  }

  async deleteSiteImage(): Promise<void> {
    await this.db.prepare('DELETE FROM site_assets WHERE id = ?').bind('singleton').run();
  }

  // ---- 导入 / 导出 ----
  async exportAll(): Promise<ExportBundle> {
    const pets = await this.listPets();
    const { results } = await this.db
      .prepare('SELECT id, mime_type, data FROM photos')
      .all<{ id: string; mime_type: string; data: ArrayBuffer }>();
    const photos: ExportPhoto[] = results.map((r) => ({
      key: r.id,
      mimeType: r.mime_type,
      dataBase64: bytesToBase64(new Uint8Array(r.data))
    }));
    return { pets, photos };
  }

  async importAll(bundle: ExportBundle): Promise<void> {
    for (const pet of bundle.pets) {
      await this.createPet(pet);
    }
    for (const photo of bundle.photos) {
      await this.putPhoto(photo.key, base64ToBytes(photo.dataBase64), photo.mimeType);
    }
  }
}
