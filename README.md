# CatInfo Lite

给每一只小猫（也支持小狗）一个「身份证」——每只宠物创建后拥有唯一、永久的二维码，扫码即可查看它的档案。

轻量的 Web 应用 + PWA，后端同时支持 **Cloudflare Workers（serverless）** 与 **自有 Node 服务器** 两种部署形态，业务 API 与前端产物完全一致。

## 功能

- **访客主页**（公开免登录）：可按宠物 id 查询，或用摄像头**扫码二维码快速进入**对应档案；也可在首页输入 `000` 调出后台访问路径弹窗（PWA 无地址栏场景下的后台入口）。展示照片、姓名与年龄、**性别标识**、绝育 / 怀孕 / 驱虫 / 疫苗情况、走失提示、主人联系方式（按场景公开）。
- **管理后台**（单用户，仅密码登录）：宠物档案的录入与修改，含照片上传、出生日期、**性别（新建必填，创建后不可改）**、绝育 / 母猫怀孕状态、驱虫、疫苗、联系方式、走失标记、二维码下载；宠物列表支持**按姓名或 id 实时搜索**。疫苗 / 驱虫记录支持**扫描兽药追溯二维码快速录入**。
- **站点设置**：可自定义**主题色、主页图片、主页标语、站点名称**，全站即时生效；页面标题统一为「页面名-站点名」，宠物页显示为「宠物名-站点名」。
- **设置向导**：首次访问六步完成初始化（部署方式、后台路径、后台密码、存储位置、站点域名、可选的快速导入），完成后永久不可再访问。
- **数据导入 / 导出**：一键导出 ZIP（数据 + 照片），或在新实例上导入还原。
- **PWA**：可安装到桌面 / 主屏。

## 快速开始

```bash
npm install
npm run build
npm start          # 等价于 node --import ./server/register.mjs server/dist/node.js
```

启动后打开提示的地址，首次访问会进入**设置向导**，按提示设置后台路径与密码即可。默认监听 `8791` 端口（被占用时自动顺延），数据默认写入仓库根目录的 `data/`。

完整部署说明（Cloudflare Workers / D1 建表 / 导出暗号语义）见 **[DEPLOY.md](DEPLOY.md)**。

## 常用命令

| 命令 | 说明 |
| --- | --- |
| `npm run build` | 构建 shared → server → web（含 PWA 图标生成） |
| `npm run typecheck` | 全工作区类型检查 |
| `npm run test` | 单元 / 接口测试 |
| `npm run smoke` | 端到端冒烟（真实起服务跑完整链路） |
| `npm run icons` | 重新生成 PWA 图标 |

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 3 + Vite + TypeScript + vue-router，PWA（manifest + Service Worker） |
| 后端 | Hono + TypeScript，同一套 API 同时跑在 Workers 与 Node Server |
| 共享 | `@catinfo/shared`：类型定义 + 纯业务规则函数，前后端共用 |
| 存储 | Storage 抽象层，两种实现：本地文件系统 / Cloudflare D1 |
| 测试 | Vitest |

## 目录结构

```
catinfo-lite/
├── shared/     # @catinfo/shared —— 类型 + 业务规则纯函数
├── server/     # Hono 服务端：API、存储实现、Workers / Node 入口
├── web/        # Vue 3 前端：访客页、后台页、设置向导
└── scripts/    # 端到端冒烟脚本
```

三个包用 npm workspaces 组织（`shared` / `server` / `web`），全部 ESM + TypeScript。

## 架构要点

- **共享业务规则**：`shared/` 只放纯函数，无副作用，时间以显式参数传入（便于测试）。有效期计算、驱虫 / 疫苗状态色块、姓名颜色、年龄推算、孕周推算等规则前后端复用同一份实现。
- **存储抽象**：`server/src/storage/types.ts` 定义统一接口，`local.ts`（本地文件）与 `d1.ts`（Cloudflare D1）两套实现可互换，业务层不感知差异。宠物档案、站点设置（主题色 / 站点名 / 标语）与主页图片均经此抽象持久化。
- **双运行时**：`server/src/worker.ts`（Workers）与 `server/src/node.ts`（Node）各自只负责入口装配与静态托管，API 逻辑集中在 `server/src/app.ts`，通过 `createApp(deps)` 工厂注入存储与配置。
- **会话**：无状态令牌 `base64url(payload).base64url(HMAC-SHA256(payload, secret))`，签名密钥由密码哈希派生——改密码即失效所有旧令牌。全程使用 WebCrypto，Workers 与 Node 22 通用。
- **密码哈希**：可插拔算法，服务器用 bcrypt，serverless 用 PBKDF2-HMAC-SHA256（Workers Free 每次调用 CPU 上限 10ms，bcryptjs 会持续触发 Error 1102）。哈希串自带算法前缀，验证时按前缀自动识别，两种可并存。
- **主题色**：站点设置里的主题色写入 CSS 变量 `--brand` / `--brand-deep` / `--brand-rgb` 全站生效，并同步 `<meta name="theme-color">`。

## API 约定

- 业务 API 挂在 `/api/...`；非 `/api` 请求交给 SPA。
- 统一错误格式 `{ error: { code, message } }`；所有响应带 `Cache-Control: no-store`。
- 后台接口（`/api/admin/pets*`、`/api/admin/settings*`）需 `Authorization: Bearer <token>`，令牌由 `POST /api/admin/login` 签发，默认有效期 12 小时。

<details>
<summary>接口清单</summary>

**初始化**

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/setup/state` | 是否已完成向导、存储后端 |
| POST | `/api/setup/submit` | 提交向导（部署方式 / 后台路径 / 密码 / 存储 / 站点域名） |
| POST | `/api/setup/import` | 快速导入（数据 + 照片） |

**后台**（需 Bearer 令牌）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/api/admin/login` | 登录，签发令牌 |
| GET | `/api/admin/pets` | 宠物列表（id 升序） |
| GET | `/api/admin/pets/:id` | 宠物完整数据（含未公开联系方式） |
| POST | `/api/admin/pets` | 新建宠物（物种、性别必填） |
| PATCH | `/api/admin/pets/:id` | 改名（物种、性别、id 不可改） |
| DELETE | `/api/admin/pets/:id` | 删除宠物（级联清理照片） |
| PUT | `/api/admin/pets/:id/photo` | 上传照片（3:4，jpg/png，≤5MB） |
| PUT | `/api/admin/pets/:id/birth` | 出生日期 |
| PUT | `/api/admin/pets/:id/neuter` | 绝育信息 |
| PUT | `/api/admin/pets/:id/reproduction` | 母猫怀孕 / 绝育状态（仅母猫） |
| PUT | `/api/admin/pets/:id/deworming` | 驱虫记录（内驱 / 外驱各一条） |
| PUT | `/api/admin/pets/:id/vaccinations` | 疫苗记录（狂犬 / 猫三联各最多 4 条） |
| PUT | `/api/admin/pets/:id/contact` | 联系方式与公开设置 |
| POST | `/api/admin/pets/:id/lost` | 标记走失 |
| DELETE | `/api/admin/pets/:id/lost` | 取消走失 |
| GET | `/api/admin/pets/:id/qr` | 二维码 PNG |
| GET | `/api/admin/settings` | 读取站点设置 |
| PUT | `/api/admin/settings` | 更新站点设置（站点名 / 主题色 / 标语） |
| PUT | `/api/admin/settings/home-image` | 上传主页图片（jpg/png，≤5MB） |
| DELETE | `/api/admin/settings/home-image` | 移除主页图片 |

**公开**

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/public/meta` | 前端引导所需元信息（不含秘密） |
| GET | `/api/public/settings` | 站点设置（主题色 / 站点名 / 标语 / 是否有主页图片） |
| GET | `/api/public/site/home-image` | 主页图片（未设置时 404，前端回退默认展示） |
| GET | `/api/public/pets/:id` | 宠物主页数据（联系方式按场景过滤） |
| GET | `/api/public/pets/:id/photo` | 宠物照片 |

</details>

## 业务规则速查

### id 规则
3 位纯数字，不足补前导 0；`000` 为保留 id（不分配、随机时跳过）。新建时校验格式有效、非保留、不重复；访客输入接受 1~3 位数字并左补 0。首页输入 `000` 会触发后台访问路径弹窗，不发起宠物查询。

### 性别
`male`（公 / ♂）/ `female`（母 / ♀）。新建时**必填**，创建后不可修改。访客主页在姓名与年龄之间以 ♂（蓝）/ ♀（粉）显示性别标识。

### 母猫怀孕 / 绝育状态
仅母猫可设置（`PUT /api/admin/pets/:id/reproduction`），默认为「不明」。四种状态：

| 状态 | 说明 |
| --- | --- |
| `sterilized` 已绝育 | 需填写绝育年月与绝育医院 |
| `intact` 未绝育 | 可记录生育次数（支持「推测」） |
| `pregnant` 怀孕 | 记录怀孕日期（YYYY-MM-DD，支持「推测」），自动推算孕周 |
| `unknown` 不明 | 默认值 |

孕周按怀孕日期到当前日期的自然日差计算，展示为「孕 N 周 M 天」/「孕 N 周」/「孕 N 天」。

### 姓名颜色
优先级：**红**（走失） > **金** > **绿** > 默认黑。
金 = 存在狂犬疫苗记录，且距「内 / 外驱中较晚的最近一次记录日期」未满 3 个自然月（**不套用两周过渡期**）；绿 = 有狂犬记录但不满足金色。

### 驱虫
内驱 / 外驱各保留并显示最近一条；内驱勾选「内外同驱」时同时计入外驱。

有效期**只设上限、不设下限**：内驱 ≤ 6 个月，外驱 / 内外同驱 ≤ 3 个月。

状态色块：

| 情形 | 色块 | 文案 |
| --- | --- | --- |
| 内 + 外均有效 | 绿 | 内外驱均在有效期 |
| 仅内驱有效 | 黄 | 内驱在有效期 |
| 仅外驱有效 | 黄 | 外驱在有效期 |
| 有记录但都无效 | 白 | 驱虫信息过期 |
| 完全无记录 | 红 | 无驱虫信息 |
| 猫，完全无记录，且年龄 ≤ 3 个月 | 绿 | 未达到驱虫药耐受年龄 |

### 疫苗
狂犬记录与猫三联信息各自独立，最多保留最近 4 条。猫三联针次版本（1 / 2 / 3 针）选定后不可修改。

有效期范围**一周 ~ 三年**（含端点），默认一年。状态色块只反映狂犬状态：

| 情形 | 色块 | 文案 |
| --- | --- | --- |
| 狂犬有效，猫三联也有效 | 绿 | 狂犬及猫三联均在有效期内 |
| 狂犬有效，猫三联不在有效期 | 绿 | 狂犬在有效期内 |
| 狂犬已过期 | 黄 | 狂犬疫苗已过期 |
| 无狂犬记录，且三联接种中或完成后 6 个自然月内 | 绿 | 正在按顺序接受免疫 |
| 无狂犬记录，且三联未开始（完全无疫苗记录），猫且年龄 ≤ 6 个月 | 绿 | 未达到免疫接种年龄 |
| 其余 | 红 | 无狂犬疫苗接种信息 |

### 药品信息与扫码录入
每条驱虫 / 疫苗接种记录都包含一份药品信息：药品名、商品名（可选）、生产企业、**兽药追溯码**、兽药批号，以及有效期。

录入时可用摄像头扫描或上传图片解析**兽药产品追溯二维码**，自动回填追溯码、药品名、兽药批号、生产企业四项。二维码中可能带出的**企业联系方式不录入、也不在宠物主页展示**——手动录入同样只有上述四项。

### 站点设置
后台「站点设置」可自定义外观，均有服务端校验：

| 项 | 规则 |
| --- | --- |
| 主题色 | `#rrggbb` 格式；写入 CSS 变量并同步 `theme-color` |
| 站点名称 | 默认 `catinfo lite`，≤ 40 字 |
| 主页标语 | 默认「每只毛孩子都有一张专属身份证」，≤ 30 字；留空回退默认文案 |
| 主页图片 | jpg / png，≤ 5MB；经 `/api/public/site/home-image` 公开访问，可预览与移除 |

### 有效期与两周过渡期
接种 / 驱虫日期 + 有效期 → 到期日；月按自然月、年按 12 个月、日按天。**过期后两周内仍按有效处理**（第 14 天仍有效，第 15 天起失效）——色块判定同样适用。

### 联系方式可见性
手机号 / QQ / 微信二维码三渠道各自设置公开开关，并分「日常」与「走失时」两套场景。未走失用日常设置，走失用走失设置，取消走失回日常。

### 照片
3:4 竖版，仅一张，jpg / png，单张 ≤ 5MB。**Cloudflare D1 单个 BLOB 硬上限 2MB**，因此生产环境依赖前端裁切压缩到 ≤ 1.5MB。

## 安全须知

- **导出暗号等同密钥**：服务器部署时，需在 **data 数据目录**（默认 `<repo>/data`，可用环境变量 `CATINFO_DATA_DIR` 覆盖；**不是程序根目录**）下创建 `<暗号>.json` 文件与 `<暗号>/` 目录，访问 `/<暗号>` 即导出全部数据（含未公开联系方式与照片）；`<暗号>` 等同密钥，必须保密。
- 后台密码仅存哈希（bcrypt 或 PBKDF2-SHA256），明文不落盘。
- 访客主页是公开的，联系方式是否展示由后台的公开开关决定——**默认全不公开**。

## License

尚未指定许可证（默认保留所有权利）。
