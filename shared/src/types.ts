/**
 * catinfo lite 共享数据模型（前端与后端共用）。
 * 说明：所有"时间"相关字段均以显式字符串表示，业务规则为纯函数、无副作用。
 * 章节对应：REQUIREMENTS.md §2.5 / §2.6 / §2.9 / §2.10 / §2.11 / §2.12 / §4。
 */
import type { Validity } from './validity';
import type { YearMonth } from './date';

/** 物种：猫 / 狗（新建时选择，创建后不可修改，§4）。 */
export type Species = 'cat' | 'dog';

/** 性别：公 / 母（创建时必填、创建后不可修改）。 */
export type Sex = 'male' | 'female';

/** 出生日期：精确到月，可标记「推测」（§2.6.1）。 */
export interface BirthDate {
  year: number;
  month: number;
  /** 勾选「推测」后，展示的日期 / 年龄后标注「推测」。 */
  estimated?: boolean;
}

/** 药品信息（驱虫 / 疫苗通用）。 */
export interface DrugInfo {
  /** 药品名 */
  name: string;
  /** 药物商品名（录入时可选） */
  tradeName?: string;
  /** 生产企业 */
  manufacturer: string;
  /** 兽药追溯码 */
  drugCode: string;
  /** 兽药批号 */
  batchNo: string;
  /** 企业联系方式（可选，扫描兽药追溯码时可能带出） */
  manufacturerContact?: string;
}

/** 绝育信息（§2.9）。 */
export interface NeuteredInfo {
  neutered: boolean;
  /** 绝育时间，精确到月（仅已绝育时存在）。 */
  date?: YearMonth;
  /** 绝育医院（仅已绝育时存在）。 */
  hospital?: string;
}

/** 母猫怀孕 / 绝育状态。 */
export type PregnancyStatus = 'sterilized' | 'intact' | 'pregnant' | 'unknown';

/** 母猫生殖信息（仅母猫使用，默认 status='unknown'）。 */
export interface ReproductiveInfo {
  status: PregnancyStatus;
  /** status='sterilized'：绝育年月 */
  neuterDate?: YearMonth;
  /** status='sterilized'：绝育医院 */
  neuterHospital?: string;
  /** status='intact'：生育次数 */
  birthCount?: number;
  /** 生育次数为推算 */
  birthCountEstimated?: boolean;
  /** status='pregnant'：怀孕日期 YYYY-MM-DD */
  pregnancyDate?: string;
  /** 怀孕日期为推算 */
  pregnancyDateEstimated?: boolean;
}

/** 走失状态（§2.7 / §2.8）。取消走失时清除 time / location。 */
export interface LostStatus {
  isLost: boolean;
  /** 走失时间，精确到日，YYYY-MM-DD。 */
  lostAt?: string;
  /** 走失地点，自由文本。 */
  lostLocation?: string;
}

/** 照片引用（§2.6：仅一张，3:4，jpg/png，≤5MB；D1 单值 BLOB ≤2MB）。 */
export interface PhotoRef {
  /** 存储键（本地文件名 / D1 photos.id） */
  key: string;
  mimeType: 'image/jpeg' | 'image/png';
  sizeBytes: number;
  width?: number;
  height?: number;
}

/** 宠物档案状态：草稿(无照片) / 建档完成(有照片)。派生自是否有照片（§2.6）。 */
export type PetStatus = 'draft' | 'active';

/**
 * 宠物档案（§2.5 / §2.6）。
 * 「草稿 / 建档完成」用是否有照片表达：photo 存在 = 建档完成，访客可见；否则草稿、访客不可见(404)。
 */
export interface Pet {
  /** 3 位纯数字 id（000 保留不使用），永久不可改。 */
  id: string;
  /** 名称（可编辑）。 */
  name: string;
  /** 物种（创建后不可修改）。 */
  species: Species;
  /** 性别（创建时必填、创建后不可修改；老数据可能缺失，缺失则不展示符号）。 */
  sex?: Sex;
  /** 出生日期（年 + 月 + 是否推测）。 */
  birth: BirthDate;
  /** 绝育信息。 */
  neutered: NeuteredInfo;
  /** 母猫怀孕 / 绝育扩展信息（仅母猫使用，默认 status='unknown'）。 */
  reproduction?: ReproductiveInfo;
  /** 走失状态。 */
  lost: LostStatus;
  /** 驱虫记录：内驱 / 外驱各保留最近一条（§2.10）。 */
  deworming?: DewormingRecord[];
  /** 疫苗集合：狂犬记录 + 猫三联信息（§2.11）。 */
  vaccinations?: VaccinationSet;
  /** 主人联系方式（§2.12，可选）。 */
  contact?: Contact;
  /** 照片引用；有照片=建档完成，无照片=草稿。 */
  photo?: PhotoRef;
  /** 便捷状态字段（可由 photo 派生，冗余存储）。 */
  status?: PetStatus;
  createdAt?: string;
  updatedAt?: string;
}

/** 驱虫类型：内驱 / 外驱（§2.10）。 */
export type DewormingKind = 'internal' | 'external';

/**
 * 驱虫记录（§2.10）。每种驱虫只保留并显示最近一条。
 * 勾选「内外同驱」的内驱记录（combo=true）同时视为一次外驱记录。
 */
export interface DewormingRecord {
  id?: string;
  kind: DewormingKind;
  /** 仅内驱有意义：勾选后该记录同时计入外驱。 */
  combo: boolean;
  /** 驱虫时间，精确到日，YYYY-MM-DD。 */
  date: string;
  drug: DrugInfo;
  /** 用一次有效期（数字 + 日/月/年）。 */
  validity: Validity;
  createdAt?: string;
}

/** 疫苗记录（§2.11）。猫三联、狂犬各自独立保留最近 4 次。 */
export interface VaccinationRecord {
  id?: string;
  /** 接种日期，精确到日，YYYY-MM-DD。 */
  date: string;
  drug: DrugInfo;
  /** 用一次有效期（数字 + 日/月/年，范围一周~三年，默认一年）。 */
  validity: Validity;
}

/** 猫三联针次版本：一针 / 两针 / 三针（选定不可改）。 */
export type TripleVersion = 1 | 2 | 3;

/**
 * 猫三联信息（§2.11.1）。
 * - records：展示用记录（最多保留最近 4 条）；
 * - cumulativeDoses：累计已接种针数（不受展示裁剪影响，进度据此判定，不回退）；
 * - completionDate：达成「接种完成」时固化的完成日期（凑满针数那一针的接种日期）。
 */
export interface CatTripleInfo {
  version: TripleVersion;
  records: VaccinationRecord[];
  cumulativeDoses: number;
  completionDate?: string;
}

/** 一只宠物的疫苗集合：狂犬记录（始终存在，可能为空）+ 猫三联信息（狗无）。 */
export interface VaccinationSet {
  rabies: VaccinationRecord[];
  triple?: CatTripleInfo;
}

/** 单个联系渠道（§2.12）：值 + 日常/走失两套场景各自的公开开关（默认均不公开）。 */
export interface ContactChannel {
  value?: string;
  dailyPublic: boolean;
  lostPublic: boolean;
}

/** 主人联系方式（§2.12）：手机号 / QQ / 微信二维码，三渠道分别设置公开。 */
export interface Contact {
  phone?: ContactChannel;
  qq?: ContactChannel;
  wechat?: ContactChannel;
}

/** 存储后端类型（§2.1 / §2.3）；serverless 后端须在部署侧预绑定。 */
export type StorageBackend = 'local' | 'object' | 'r2' | 'kv' | 'd1';

/** 站点配置（§2.1 设置向导）。密码哈希：服务器用 bcrypt、serverless 用 PBKDF2（§5 E1）。 */
export interface Settings {
  /** 后台访问路径（须字母开头、不含 3 位纯数字段）。 */
  adminPath: string;
  /** 密码哈希串（`$2b$...` 或 `pbkdf2-sha256$...`）。 */
  passwordHash: string;
  /** 站点域名（可选，用于拼二维码 URL）。 */
  siteDomain?: string;
  storageBackend: StorageBackend;
  /** 向导是否已完成；完成后永久不可再访问。 */
  wizardCompleted: boolean;
  /** 主题色（#rrggbb）。站点设置，可选；老实例缺省时回退默认值。 */
  themeColor?: string;
  /** 站点名称。可选；老实例缺省时回退默认值。 */
  siteName?: string;
  /** 主页标语。可选；缺省或空串时回退默认文案。 */
  slogan?: string;
  /** 主页自定义图片的元信息（二进制存于独立的站点图片存储）。 */
  homeImage?: {
    mimeType: 'image/jpeg' | 'image/png';
    sizeBytes: number;
  };
}

/** 站点外观默认值（前后端共用，向后兼容老实例）。 */
export const DEFAULT_THEME_COLOR = '#f4a261';
export const DEFAULT_SITE_NAME = 'catinfo lite';
export const DEFAULT_SLOGAN = '每只毛孩子都有一张专属身份证';
/** 主页标语最大字符数（按 Unicode 码点计）。 */
export const SLOGAN_MAX_LENGTH = 30;
/** 站点名称最大字符数。 */
export const SITE_NAME_MAX_LENGTH = 40;

/** 判断宠物档案是否"建档完成"（有照片）——决定访客是否可见（§2.6 / §4）。 */
export function isProfileComplete(pet: Pick<Pet, 'photo'>): boolean {
  return Boolean(pet.photo);
}

/** 派生宠物状态：draft（草稿，访客不可见） / active（建档完成）。 */
export function getPetStatus(pet: Pick<Pet, 'photo'>): PetStatus {
  return pet.photo ? 'active' : 'draft';
}
