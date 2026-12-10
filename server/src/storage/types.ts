/**
 * 存储抽象层接口（REQUIREMENTS.md §2.3 / §6.1）。
 * 同一套接口同时适用于「本地文件系统」与「Cloudflare D1」两种实现。
 *
 * 设计要点：
 * - 配置读写（Settings）与宠物 CRUD 分离；
 * - 照片单独存取（D1 用 BLOB，单值必须 ≤ 2MB —— D1 硬限制）；
 * - 提供导入 / 导出所需的整体读写接口。
 */
import type { Pet, Settings } from '@catinfo/shared';

/** D1 单值 BLOB 上限：2MB（2 * 1024 * 1024 字节）。 */
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

/** 照片引用元信息。 */
export interface PhotoRef {
  /** 存储键（本地文件名 / D1 photos.id）。 */
  key: string;
  mimeType: string;
  sizeBytes: number;
}

/** 照片内容（引用 + 二进制）。 */
export interface StoredPhoto {
  ref: PhotoRef;
  bytes: Uint8Array;
}

/** 配置读写。 */
export interface SettingsStore {
  getSettings(): Promise<Settings | null>;
  saveSettings(settings: Settings): Promise<void>;
  clearSettings(): Promise<void>;
}

/** 宠物 CRUD。 */
export interface PetStore {
  /** 按 id 升序返回全部宠物。 */
  listPets(): Promise<Pet[]>;
  getPet(id: string): Promise<Pet | null>;
  createPet(pet: Pet): Promise<void>;
  updatePet(pet: Pet): Promise<void>;
  /** 删除宠物并级联清理其照片。 */
  deletePet(id: string): Promise<void>;
}

/** 照片存取。 */
export interface PhotoStore {
  getPhoto(key: string): Promise<StoredPhoto | null>;
  putPhoto(key: string, bytes: Uint8Array, mimeType: string): Promise<PhotoRef>;
  deletePhoto(key: string): Promise<void>;
}

/** 导出包中的照片（base64 便于序列化进 JSON / ZIP）。 */
export interface ExportPhoto {
  key: string;
  mimeType: string;
  dataBase64: string;
}

/** 导出包：数据 + 照片（不含后台配置中的敏感项，见 §2.2 导出规格）。 */
export interface ExportBundle {
  settings?: Settings;
  pets: Pet[];
  photos: ExportPhoto[];
}

/** 主页自定义图片（站点设置的一部分，独立于宠物照片存取）。 */
export interface SiteImage {
  bytes: Uint8Array;
  mimeType: string;
  sizeBytes: number;
}

/** 站点图片存储：单张主页图片。 */
export interface SiteImageStore {
  getSiteImage(): Promise<SiteImage | null>;
  putSiteImage(bytes: Uint8Array, mimeType: string): Promise<void>;
  deleteSiteImage(): Promise<void>;
}

/** 导入 / 导出所需的整体读写。 */
export interface ImportExportStore {
  exportAll(): Promise<ExportBundle>;
  importAll(bundle: ExportBundle): Promise<void>;
}

/** 完整存储接口。 */
export interface Storage
  extends SettingsStore,
    PetStore,
    PhotoStore,
    SiteImageStore,
    ImportExportStore {
  /** 初始化（创建目录 / 校验表结构等）。 */
  init(): Promise<void>;
}
