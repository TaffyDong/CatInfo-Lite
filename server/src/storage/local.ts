/**
 * 本地文件系统存储实现骨架（REQUIREMENTS.md §2.3 / §6.1）。
 * - 数据存单个 JSON 文件；
 * - 照片存文件目录；
 * - 写入采用「先写临时文件再 rename」的原子写入，避免半截文件。
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Pet, Settings } from '@catinfo/shared';
import type {
  ExportBundle,
  PhotoRef,
  SiteImage,
  Storage,
  StoredPhoto
} from './types';
import { MAX_PHOTO_BYTES } from './types';

interface DbShape {
  settings: Settings | null;
  pets: Pet[];
}

export class LocalStorage implements Storage {
  constructor(private readonly baseDir: string) {}

  private dataFile(): string {
    return path.join(this.baseDir, 'data.json');
  }

  private photosDir(): string {
    return path.join(this.baseDir, 'photos');
  }

  private photoPath(key: string): string {
    // basename 防止路径穿越
    return path.join(this.photosDir(), path.basename(key));
  }

  /** 主页自定义图片的二进制路径（固定文件名，存于数据根目录）。 */
  private siteImagePath(): string {
    return path.join(this.baseDir, 'site-home-image');
  }

  private siteImageMetaPath(): string {
    return `${this.siteImagePath()}.json`;
  }

  async init(): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.mkdir(this.photosDir(), { recursive: true });
  }

  private async read(): Promise<DbShape> {
    try {
      const raw = await fs.readFile(this.dataFile(), 'utf8');
      const parsed = JSON.parse(raw) as Partial<DbShape>;
      return { settings: parsed.settings ?? null, pets: parsed.pets ?? [] };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { settings: null, pets: [] };
      }
      throw err;
    }
  }

  /** 原子写入：写临时文件再 rename。 */
  private async atomicWrite(db: DbShape): Promise<void> {
    const target = this.dataFile();
    const tmp = `${target}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
    await fs.rename(tmp, target);
  }

  async getSettings(): Promise<Settings | null> {
    return (await this.read()).settings;
  }

  async saveSettings(settings: Settings): Promise<void> {
    const db = await this.read();
    db.settings = settings;
    await this.atomicWrite(db);
  }

  async clearSettings(): Promise<void> {
    const db = await this.read();
    db.settings = null;
    await this.atomicWrite(db);
  }

  async listPets(): Promise<Pet[]> {
    const db = await this.read();
    return [...db.pets].sort((a, b) => a.id.localeCompare(b.id));
  }

  async getPet(id: string): Promise<Pet | null> {
    const db = await this.read();
    return db.pets.find((p) => p.id === id) ?? null;
  }

  async createPet(pet: Pet): Promise<void> {
    const db = await this.read();
    if (db.pets.some((p) => p.id === pet.id)) {
      throw new Error(`宠物 ${pet.id} 已存在`);
    }
    db.pets.push(pet);
    await this.atomicWrite(db);
  }

  async updatePet(pet: Pet): Promise<void> {
    const db = await this.read();
    const idx = db.pets.findIndex((p) => p.id === pet.id);
    if (idx < 0) {
      throw new Error(`宠物 ${pet.id} 不存在`);
    }
    db.pets[idx] = pet;
    await this.atomicWrite(db);
  }

  async deletePet(id: string): Promise<void> {
    const db = await this.read();
    db.pets = db.pets.filter((p) => p.id !== id);
    await this.atomicWrite(db);
    // 级联清理该宠物照片（照片 key 约定为宠物 id）
    await this.deletePhoto(id);
  }

  async getPhoto(key: string): Promise<StoredPhoto | null> {
    const p = this.photoPath(key);
    try {
      const meta = JSON.parse(await fs.readFile(`${p}.json`, 'utf8')) as PhotoRef;
      const buf = await fs.readFile(p);
      return { ref: meta, bytes: new Uint8Array(buf) };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async putPhoto(key: string, bytes: Uint8Array, mimeType: string): Promise<PhotoRef> {
    if (bytes.byteLength > MAX_PHOTO_BYTES) {
      throw new Error('照片超过 2MB 上限');
    }
    await fs.mkdir(this.photosDir(), { recursive: true });
    const p = this.photoPath(key);
    await fs.writeFile(p, Buffer.from(bytes));
    const ref: PhotoRef = { key, mimeType, sizeBytes: bytes.byteLength };
    await fs.writeFile(`${p}.json`, JSON.stringify(ref), 'utf8');
    return ref;
  }

  async deletePhoto(key: string): Promise<void> {
    const p = this.photoPath(key);
    await fs.rm(p, { force: true });
    await fs.rm(`${p}.json`, { force: true });
  }

  // ---- 站点图片（主页自定义图片） ----
  async getSiteImage(): Promise<SiteImage | null> {
    try {
      const meta = JSON.parse(await fs.readFile(this.siteImageMetaPath(), 'utf8')) as {
        mimeType: string;
        sizeBytes: number;
      };
      const buf = await fs.readFile(this.siteImagePath());
      return {
        bytes: new Uint8Array(buf),
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes
      };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async putSiteImage(bytes: Uint8Array, mimeType: string): Promise<void> {
    await fs.mkdir(this.baseDir, { recursive: true });
    await fs.writeFile(this.siteImagePath(), Buffer.from(bytes));
    await fs.writeFile(
      this.siteImageMetaPath(),
      JSON.stringify({ mimeType, sizeBytes: bytes.byteLength }),
      'utf8'
    );
  }

  async deleteSiteImage(): Promise<void> {
    await fs.rm(this.siteImagePath(), { force: true });
    await fs.rm(this.siteImageMetaPath(), { force: true });
  }

  async exportAll(): Promise<ExportBundle> {
    const db = await this.read();
    // 骨架：暂不打包照片二进制，后续阶段补全（读 photosDir 逐个 base64）。
    return { settings: db.settings ?? undefined, pets: db.pets, photos: [] };
  }

  async importAll(bundle: ExportBundle): Promise<void> {
    const db = await this.read();
    db.settings = bundle.settings ?? null;
    db.pets = bundle.pets;
    await this.atomicWrite(db);
  }
}
