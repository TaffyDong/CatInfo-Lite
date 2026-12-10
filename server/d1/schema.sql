-- catinfo lite · Cloudflare D1 建表 SQL（阶段一：宠物 / 照片 / 配置）
-- 说明：
--   * 宠物数据整体以 JSON 存于 pets.data（便于与本地实现的 JSON 结构统一）；
--   * 照片以 BLOB 存储，单值必须 ≤ 2MB（D1 硬限制，见 CHECK 约束）；
--   * 配置以 key/value 存储（单例 key = 'singleton'）。

PRAGMA foreign_keys = ON;

-- 站点配置（向导完成后一次性写入）
CREATE TABLE IF NOT EXISTS settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL
);

-- 宠物档案
CREATE TABLE IF NOT EXISTS pets (
  id         TEXT PRIMARY KEY,
  species    TEXT NOT NULL CHECK (species IN ('cat', 'dog')),
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 照片（BLOB，单值 ≤ 2MB = 2097152 字节）
CREATE TABLE IF NOT EXISTS photos (
  id         TEXT PRIMARY KEY,
  pet_id     TEXT NOT NULL,
  mime_type  TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
  data       BLOB NOT NULL CHECK (length(data) <= 2097152),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (pet_id) REFERENCES pets (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_photos_pet_id ON photos (pet_id);
CREATE INDEX IF NOT EXISTS idx_pets_species ON pets (species);

-- 站点图片（主页自定义图片，单例）。BLOB 同样受 D1 单值 ≤ 2MB 硬限制。
CREATE TABLE IF NOT EXISTS site_assets (
  id         TEXT PRIMARY KEY,
  mime_type  TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 2097152),
  data       BLOB NOT NULL CHECK (length(data) <= 2097152),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
