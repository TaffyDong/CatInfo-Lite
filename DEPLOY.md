# catinfo lite 部署指南

本项目支持两种部署形态，业务 API 与前端产物完全一致：

- **A. Cloudflare Workers**（serverless，D1 存储，静态资源由 Workers Static Assets 提供）
- **B. 本地 / 自有 Node 服务器**（LocalStorage，静态资源由 Node 进程托管）

前端为纯静态 SPA（`web/dist`），两种形态共用。构建命令统一：

```bash
npm install
npm run build     # 构建 shared → server(dist) → web(dist)，含生成 PWA PNG 图标
```

---

## A. Cloudflare Workers

### 1. 创建 D1 数据库
```bash
npx wrangler d1 create catinfo-lite
```
把命令输出的 `database_id` 回填到根目录 `wrangler.toml` 的 `[[d1_databases]]` 中（当前是占位符）。

### 2. 建表
```bash
npx wrangler d1 execute catinfo-lite --file=server/d1/schema.sql
```
（远程库加 `--remote`；本地开发加 `--local`。）表结构见 `server/d1/schema.sql`，照片以 BLOB 存储且带 `CHECK (length(data) <= 2097152)`。

### 3. 配置运行时变量（`wrangler.toml` 的 `[vars]`）
- `AUTH_ALGO = "pbkdf2-sha256"` —— **必须**。Workers Free 每次调用 CPU 上限 10ms，bcryptjs 约 60–100ms 会持续触发 `Error 1102`（见下方 E1 说明）。
- `EXPORT_UUID = "<足够长的随机串>"` —— 导出暗号，**等同密钥，必须保密**；换成你自己的随机串。

### 4. 部署
```bash
npm run build
npx wrangler deploy
```
- 静态资源：`wrangler.toml` 的 `[assets]` 指向 `web/dist`（`binding = "ASSETS"`，`not_found_handling = "single-page-application"` 做 SPA 回退）。
- 路由归属：Worker 入口 `server/src/worker.ts` 显式判断——`/api/*`、`/health`、以及 `/<EXPORT_UUID>` 交给 Hono 应用；其余路径交给 `env.ASSETS`。因 `EXPORT_UUID` 是运行时变量，无法用静态配置表达，故在入口里分发，而不是依赖 `run_worker_first`。

---

## B. 本地 / 自有 Node 服务器

### 1. 构建并启动
```bash
npm install
npm run build
npm start          # 等价于 node --import ./server/register.mjs server/dist/node.js
```
打开 `http://<主机>:<端口>/`，首次访问会进入**设置向导**，由向导设置后台路径与密码。

### 2. 环境变量（参考 `.dev.vars.example`）
| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8791` | 监听端口。**不要用 8787**（被 ACP 桥接占用）。启动前会探测占用并顺延。 |
| `CATINFO_DATA_DIR` | `<repo>/data` | 数据根目录：`data.json`、`photos/`，以及导出暗号的 `<uuid>.json` + `<uuid>/`。 |
| `AUTH_ALGO` | `bcrypt` | 本地无 CPU 限制，用 `bcrypt`；与 serverless 的 pbkdf2 数据可共存（按哈希前缀自动识别）。 |
| `WEB_DIST_DIR` | `<repo>/web/dist` | 前端产物目录（可选覆盖）。 |
| `EXPORT_UUID` | 空 | 可选。设置后额外启用 serverless 风格 ZIP 导出（见下）。 |

### 3. 静态托管与 SPA 回退
Node 入口 `server/src/node.ts`：`/api/*` 交给 API；其余路径先找 `web/dist` 静态文件，未命中回退 `index.html`。

---

## 导出暗号（数据导出）怎么用

> 导出内容为 **全部数据（含未公开的联系方式） + 全部照片**，**不含**后台路径 / 密码哈希 / 站点域名 / 存储配置。**`<uuid>` 等同密钥，必须保密。**

### serverless（Cloudflare Workers）
用环境变量 `EXPORT_UUID`：访问 `https://<站点>/<EXPORT_UUID>` 直接下载 ZIP（`data.json` + `photos/`）。改掉 `EXPORT_UUID` 即更换/关闭。

### 服务器（Node）
用**双要素文件+目录**（同一操作系统目录下文件与目录不能同名，故用一个 `.json` 文件 + 同名目录）。这对文件/目录需要创建在**程序的数据目录（data 目录）**下，而**不是**程序（仓库）根目录。数据目录默认为 `<repo>/data`，可用环境变量 `CATINFO_DATA_DIR` 覆盖：
```bash
cd "$CATINFO_DATA_DIR"          # 数据目录（默认 <repo>/data），不是程序根目录
touch <uuid>.json && mkdir <uuid>
```
此后访问 `/<uuid>` 即触发导出：
- 导出 JSON 写入 `<uuid>.json`
- 含数据的 ZIP 写入 `<uuid>/catinfo-export.zip`

页面**不提供下载**（管理员登录服务器自取）。删除 `<uuid>.json` 或 `<uuid>/` 任一即关闭导出。每次触发都会**覆盖**同名文件/压缩包（即每次拿到最新快照）。

---

## 重要提醒

### 照片体积差异（务必注意）
- 需求（§2.6）允许上传 **≤ 5MB** 的照片。
- 但 **Cloudflare D1 单个 BLOB 硬上限 2MB**（`server/d1/schema.sql` 用 `CHECK` 约束，存储层 `MAX_PHOTO_BYTES = 2MB`）。
- **因此生产环境必须依赖前端裁切/压缩把照片压到 ≤ 1.5MB**（3:4 裁切已在客户端完成，服务端再校验比例）。Workers + D1 部署尤其要确保前端压缩到位，否则上传会因超 2MB 失败。

### E1：为什么 serverless 用 PBKDF2-SHA256
- Workers Free 每次调用 CPU 上限 **10ms**；`bcryptjs` 单次约 60–100ms CPU，会持续触发 `Error 1102`。
- 因此 serverless 设 `AUTH_ALGO=pbkdf2-sha256`（WebCrypto PBKDF2-HMAC-SHA256，默认 10 万次迭代）；本地 Node 服务器用 `bcryptjs`。
- 两种哈希串自带算法前缀（`$2a$...` / `pbkdf2-sha256$...`），**验证时按前缀自动识别**，可在同一份数据里并存；导出数据不含密码哈希，不受影响。

### PWA 安装
- `web/dist` 含 `manifest.webmanifest`、`sw.js`、`icon-192.png`、`icon-512.png`（图标由 `web/scripts/generate-icons.mjs` 纯 Node 生成，`npm run build` 前自动执行）。
- 仅保证**在线可用**：Service Worker 为「网络优先」，**不承诺离线打开**。

---

## 端到端自检
```bash
npm install && npm run test && npm run typecheck && npm run build && node scripts/smoke-test.mjs
```
`scripts/smoke-test.mjs` 会真实启动 Node 服务器（自动选空闲端口、临时数据目录），覆盖：向导 → 登录 → 建档 → 传图 → 访客可见/草稿 404 → 照片/二维码 → 走失场景切换 → 两种导出语义（serverless ZIP / 服务器文件+目录落盘）→ 导入等关键链路，跑完自动清理。
