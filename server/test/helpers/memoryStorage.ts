/**
 * 内存版 Storage 测试替身。
 * 完整实现 server/src/storage/types.ts 的 Storage 接口，用于 API 层单元测试，
 * 避免依赖真实文件系统 / Cloudflare D1。
 */
import type { Pet, Settings } from '@catinfo/shared';
import type {
  ExportBundle,
  ExportPhoto,
  PhotoRef,
  Storage,
  StoredPhoto
} from '../../src/storage/types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function bytesToBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

interface StoredPhotoEntry {
  bytes: Uint8Array;
  mime: string;
}

export class MemoryStorage implements Storage {
  private settings: Settings | null = null;
  private readonly pets = new Map<string, Pet>();
  private readonly photos = new Map<string, StoredPhotoEntry>();

  async init(): Promise<void> {
    /* no-op */
  }

  // ---- 配置 ----
  async getSettings(): Promise<Settings | null> {
    return this.settings ? clone(this.settings) : null;
  }

  async saveSettings(settings: Settings): Promise<void> {
    this.settings = clone(settings);
  }

  async clearSettings(): Promise<void> {
    this.settings = null;
  }

  // ---- 宠物 ----
  async listPets(): Promise<Pet[]> {
    return [...this.pets.values()]
      .map(clone)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  async getPet(id: string): Promise<Pet | null> {
    const pet = this.pets.get(id);
    return pet ? clone(pet) : null;
  }

  async createPet(pet: Pet): Promise<void> {
    if (this.pets.has(pet.id)) throw new Error(`宠物 ${pet.id} 已存在`);
    this.pets.set(pet.id, clone(pet));
  }

  async updatePet(pet: Pet): Promise<void> {
    if (!this.pets.has(pet.id)) throw new Error(`宠物 ${pet.id} 不存在`);
    this.pets.set(pet.id, clone(pet));
  }

  async deletePet(id: string): Promise<void> {
    this.pets.delete(id);
    this.photos.delete(id);
  }

  // ---- 照片 ----
  async getPhoto(key: string): Promise<StoredPhoto | null> {
    const entry = this.photos.get(key);
    if (!entry) return null;
    const ref: PhotoRef = { key, mimeType: entry.mime, sizeBytes: entry.bytes.length };
    return { ref, bytes: entry.bytes.slice() };
  }

  async putPhoto(key: string, bytes: Uint8Array, mimeType: string): Promise<PhotoRef> {
    this.photos.set(key, { bytes: bytes.slice(), mime: mimeType });
    return { key, mimeType, sizeBytes: bytes.length };
  }

  async deletePhoto(key: string): Promise<void> {
    this.photos.delete(key);
  }

  // ---- 导入 / 导出 ----
  async exportAll(): Promise<ExportBundle> {
    const photos: ExportPhoto[] = [...this.photos.entries()].map(([key, entry]) => ({
      key,
      mimeType: entry.mime,
      dataBase64: bytesToBase64(entry.bytes)
    }));
    return { pets: await this.listPets(), photos };
  }

  async importAll(bundle: ExportBundle): Promise<void> {
    for (const pet of bundle.pets) await this.createPet(pet);
    for (const photo of bundle.photos) {
      await this.putPhoto(photo.key, base64ToBytes(photo.dataBase64), photo.mimeType);
    }
  }
}
