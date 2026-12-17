<div align="center">

<img src="assets/icon.png" width="112" alt="堆友Agent">

# 堆友Agent for magpie

### 浏览器 Cookie 登录一次，51 个模型（25 文本、7 图片、19 视频）、堆豆余额和每日签到一起接进 magpie。

[![version](https://img.shields.io/badge/version-0.3.7-111111)](CHANGELOG.md)
[![channel](https://img.shields.io/badge/channel-d.design-2f81f7)](#通道与能力)
[![models](https://img.shields.io/badge/models-51-6ea8fe)](#模型目录)
[![license](https://img.shields.io/badge/license-MIT-111111)](LICENSE)

<sub>私人仓库 · 仅限受邀成员使用 · 基于 <code>baijiu666/magpie-design</code> 0.3.7（上游仓库 404，本地冻结）· 维护 <a href="https://github.com/Zey0829">Zey0829</a></sub>

</div>

---

> 非官方插件，与 堆友 / D.DESIGN 没有隶属或合作关系。
> 私人仓库，请勿外传或公开分发。

把 [magpie](https://usemagpie.ai) 接到堆友Agent（`ddesign`）。用浏览器 Cookie 登录后，同一组凭据可以聊天（含工具调用与 SSE）、生成图片和视频，并在额度卡片看堆豆余额、每日签到。

## 通道与能力

### 登录态与请求转发

- 所有请求走 `https://d.design/api/agent/v1`，请求头带 Cookie 和 `x-csrf-token`（取自浏览器 Cookie 的 `XSRF-TOKEN`）。
- 聊天：`POST /v1/chat/completions` 转发到上游 `/chat/completions`。`model` 先按目录映射为上游 `apiId`（接受公开 id、显示名、`apiId` 和旧公开别名）；`tools`、`tool_choice` 与 `role:"tool"` 结果原样转发；转发前删除 `content-length`。
- `POST /v1/images/generations`、`POST /v1/videos`、`GET /v1/videos/{id}`、`GET /v1/videos/{id}/content` 走媒体接口，见下文。
- 失败关闭：`/v1/images/edits` 明确返回 400；不支持的请求方法返回 405；其它未实现端点返回 501 `not_implemented`。
- 登录方式只有一个：`浏览器登录`（oauth 形态）。

### 响应回显与 SSE

- **model 回显**：只有与请求模型等价的值（目录公开 id、显示名、`apiId`、旧公开别名，忽略大小写）会归一为目录**公开 id**；请求传公开 id、旧别名或 gateway 传 `apiId`（如 `moonshot/kimi-k2.7-code` → `kimi-k2.7-code`）结果相同。未知值、缺失值或另一个模型名一律原样透传，不掩盖真实换模型。流式（SSE）与非流式（JSON）共用该路径。
- **reasoning 双写**：`choices[].message`、`choices[].delta` 与根对象的 `reasoning_content` ↔ `reasoning` 互为副本；两边都有不同值时保持原文不动。
- **SSE**：逐行解析、跨 chunk 缓冲，原样保留 LF / CRLF 与空行；连续 `data:` 行按 SSE 规范以 `\n` 拼接；`[DONE]` 后停止转发后续事件；已转发过数据事件但流内缺 `[DONE]` 时在流结束时补 `data: [DONE]`（沿用换行风格），空流不补。改写过的帧压成单行 `data: <json>`，未改写的帧逐行原样输出；注释行、`event:` 等非 data 行保留；坏帧输出 error 事件。
- 非流式 JSON 同样应用回显与双写；改写后删除旧的 `content-length`，流式另删 `content-encoding`。

### 超时、重试与并发闸门

- **超时**：聊天首包（响应头或首个流分片）默认 60 秒；SSE 与响应体分片之间的空闲默认 120 秒；媒体/积分 JSON 请求默认 30 秒。超时统一为 `TimeoutError`，SSE 空闲超时让已返回的流以 `TimeoutError` 报错。
- **重试（仅输出前）**：聊天在尚未向宿主输出任何分片或正文前，对网络错误、首包超时、空流、502/503/504 重试（默认 1 次，线性退避 300ms × 次数）。一旦已转发首个分片，中途断流或空闲超时直接报错，不重试。429 不自动重试；媒体建任务（可能扣堆豆）不重试；媒体查询/目录请求不自动重试，由宿主重试。
- **并发闸门**：每账号一个本地闸门（loader 实例内）；默认 1 个在途请求、相邻请求起点间隔 250ms。`package.json` 不声明 `maxConcurrency`（宿主实测值未知）。聊天占位从发请求起持续到响应体结束/取消；媒体每次 HTTP 调用占位到正文读完。
- **冷却**：429 按 `Retry-After` 冷却，没有该头时默认 60 秒；403 风控分类进入风控冷却（10 分钟起，连续风控指数退避，封顶 30 分钟）；成功响应清零风控连击。冷却期内新请求不发上游，直接返回 429 `{ error: { code: "account_cooldown", ... } }` 与整数秒 `Retry-After`。冷却状态在 loader 实例内，不落盘。

| 环境变量 | 默认 | 说明 |
|---|---|---|
| `DDESIGN_MAX_CONCURRENCY` | `1` | 每账号同时在途的上游请求数 |
| `DDESIGN_MIN_INTERVAL_MS` | `250` | 相邻上游请求起点的最小间隔 |
| `DDESIGN_FIRST_PACKET_TIMEOUT_MS` | `60000` | 聊天/媒体首包超时 |
| `DDESIGN_STREAM_IDLE_TIMEOUT_MS` | `120000` | SSE / 响应体分片空闲超时 |
| `DDESIGN_REQUEST_TIMEOUT_MS` | `30000` | 媒体/积分 JSON 请求超时 |
| `DDESIGN_MAX_RETRIES` | `1` | 聊天输出前重试次数 |
| `DDESIGN_RETRY_BACKOFF_MS` | `300` | 线性退避基数 |
| `DDESIGN_CATALOG_TTL_MS` | `300000` | 媒体目录缓存 TTL |
| `DDESIGN_RATE_LIMIT_COOLDOWN_MS` | `60000` | 429 无 `Retry-After` 时的冷却 |
| `DDESIGN_RISK_COOLDOWN_MS` | `600000` | 403 风控冷却基数 |
| `DDESIGN_MAX_COOLDOWN_MS` | `1800000` | 冷却封顶（30 分钟） |

### 错误分类与脱敏

- **401**：有登录失效证据才写 `X-Magpie-Sign-In: expired`，裸 401 不写该头；正文原样透传。
- **402**：原样透传正文并写 `X-Magpie-Sign-In: kept`。
- **403**：改为结构化 JSON `{ error: { message, type: "permission_error", code, hint, status: 403 } }`，`code` 三分类：`content_filtered`（内容审核）、`risk_control`（风控/频繁/人机验证）、`permission_denied`（无权限/未开通/会员）；`hint` 给中文下一步提示；风控同时开启本地冷却。这是有意偏离：403 不再原样透传正文。
- **429**：解析 `Retry-After`（秒数、小数、HTTP 日期，`retry-after-ms` 优先）为毫秒；原样透传正文与响应头（含 `Retry-After`），并按账号开启本地冷却。
- **499 / 504 / 502**：`AbortError` → 499 `request_aborted`；`TimeoutError` → 504 `upstream_timeout`；连通错误 → 502。其它非 2xx 状态码、正文与关键头原样透传；HTTP 200 业务错误按语义转码并保留上游原文。
- **脱敏**：生成的错误文案、`usage` 错误与响应摘要经 `src/redact.mjs` 处理，覆盖 `cookie:` 整行、`csrf` / `x-csrf-token`、`authorization` / `token` / `password` / `secret` / `api_key`、`Bearer` / `Basic`、JWT、`sk-` / `key-` 形态令牌、手机号中段；上游原始正文（透传证据）不改写；`redactHeaders` 将敏感头替换为 `[REDACTED]`。

### 媒体接口

- **图片**：`POST /v1/images/generations` → 上游 `integrateGenerate`。`size` 按模型 `whConfig` 归一 ratio/clarity（只支持 2K 的模型自动用 `resolutionConfig` 允许值），轮询到完成后返回 `{ created, data: [{ url }] }`，响应头 `X-Magpie-Catalog` 标明目录来源。
- **视频**：`POST /v1/videos` 建任务返回 `{ id, object: "video", status: "queued", progress: 0 }`；`GET /v1/videos/{id}` 返回宿主状态枚举（`queued` / `in_progress` / `completed` / `failed`）与 `progress`；`GET /v1/videos/{id}/content` 返回视频字节与上游 `content-type`（不是 302，按空闲超时守卫流）。
- `/images/edits` 返回 400；带 `input_reference` / `last_frame` / `reference_images` / `last_frame_image` 的视频请求返回 400（参考图/参考视频未接）。
- **目录缓存**：按账号 Cookie 的 SHA-256 短哈希为键，TTL 5 分钟（`DDESIGN_CATALOG_TTL_MS`）+ single-flight + last-good；失败不缓存。过期刷新失败回 last-good 并标 `last-good-stale`；首次失败走静态目录兜底并标 `static-stale`，目录成功但缺模型而静态目录有时标 `static-unconfirmed`，都缺失标 `catalog-miss` / `catalog-unavailable`。静态兜底不带 `whConfig`，图片按请求 `size` 或默认 1024×1024 发送。

## 模型目录

- 51 个模型：25 个文本 + 7 个图片 + 19 个视频，来自 2026-12-16 真实账号读取的上游目录（文本 `/api/agent/v1/models`；媒体 `listIntegrateModel/new` 按 `publicId` 去重）。文本 25 个是静态目录，不实时拉取；媒体条目在目录可用时按上游实时校正。
- **文本公开 id**：25 个文本模型对外 id 为干净 slug，显示名字母数字包含 id 字母数字且全目录不重名（避免宿主前端 rawId/tell 规则露出原始 id 小字）；上游真实 id 保留在 `apiId` / `api.id`（如 `kimi-k2.7-code` → `moonshot/kimi-k2.7-code`）。旧公开 id（`moonshot/kimi-k2.7-code`、`MiniMax/MiniMax-M3`、`bedrock/claude-sonnet-5`、`vertex/claude-sonnet-5`）只作请求别名兼容，不列在模型表里；能力、上下文、输出、费用等元数据不变。
- **本机实机暴露（2026-12-17）**：`24 exposed of 51`。插件 `provider.models` 返回全部 51 个；宿主实际暴露哪些由勾选与隐藏设置决定。本机 7 个图片模型与 19 个视频模型在供应商编辑器里隐藏，文本 `GPT-6.1 Sol` 标记为 delisted，所以当前默认暴露 24 个文本模型。
- 堆豆成本（2026-12-16 目录 `pointRule`）：图片 10 / 25 / 60 堆豆；视频 14–90 堆豆（最便宜 `HappyWan` I2V 14）。插件不把堆豆写进 `cost`（宿主 `cost` 是 USD/百万 token）。

### 文本（25）

| 模型 id | 显示名 | 上下文 | 输出 | reasoning | tools | vision | video 输入 | cost（USD/百万 token） |
|---|---|---:|---:|---|---|---|---|---|
| `qwen3.8-flash` | — | 990998 | 65536 | 是 | 是 | 是 | 是 | 0.15 / 0.47 |
| `qwen3.8-max` | — | 990998 | 65536 | 是 | 是 | 是 | 是 | 0.15 / 0.6 |
| `kimi-k2.7-code` | Kimi K2.7 Code | 262144 | 46384 | 是 | 是 | 是 | 是 | 0.15 / 0.6 |
| `minimax-m3` | MiniMax-M3 | 1000000 | 524288 | 是 | 是 | 是 | 是 | 0.15 / 0.6 |
| `gemini-3.5-flash` | — | 1048576 | 65536 | 是 | 是 | 是 | 是 | 0.15 / 0.6 |
| `glm-5.2` | — | 1000000 | 128000 | 是 | 是 | 否 | 否 | 1.74 / 3.48 |
| `qwen3.7-plus` | — | 1000000 | 64000 | 是 | 是 | 是 | 是 | 1.74 / 3.48 |
| `qwen3.7-max` | — | 1000000 | 64000 | 是 | 是 | 否 | 否 | 1.74 / 3.48 |
| `deepseek-v4-pro` | — | 1000000 | 384000 | 是 | 是 | 否 | 否 | 1.74 / 3.48 |
| `deepseek-v4-flash-0731` | DeepSeek V4 Flash 0731 | 1050000 | 384000 | 是 | 是 | 否 | 否 | 0.14 / 0.28 |
| `kimi-k2.6` | — | 256000 | 65500 | 是 | 是 | 是 | 否 | 0.14 / 0.28 |
| `gpt-5.6-terra` | — | 1178000 | 128000 | 是 | 是 | 是 | 否 | 10 / 45 |
| `gpt-5.6-luna` | — | 1178000 | 128000 | 是 | 是 | 是 | 否 | 10 / 45 |
| `gpt-5.6-sol` | — | 1178000 | 128000 | 是 | 是 | 是 | 否 | 10 / 45 |
| `gpt-5.5-0424-global` | — | 1050000 | 128000 | 是 | 是 | 是 | 否 | 10 / 45 |
| `claude-sonnet-5` | Claude Sonnet 5 | 1000000 | 64000 | 是 | 是 | 是 | 否 | 3 / 15 |
| `claude-sonnet-5-bedrock` | Claude Sonnet 5 (Bedrock) | 1000000 | 64000 | 是 | 是 | 是 | 否 | 3 / 15 |
| `claude-sonnet-5-vertex` | Claude Sonnet 5 (Vertex) | 1000000 | 64000 | 是 | 是 | 是 | 否 | 3 / 15 |
| `claude-sonnet-4-6` | Claude Sonnet 4.6 | 1000000 | 64000 | 是 | 是 | 是 | 否 | 3 / 15 |
| `qwen3.6-plus` | Qwen 3.6 Plus | 262144 | 32768 | 否 | 是 | 是 | 否 | 1 / 4 |
| `qwen4-max` | — | 990998 | 65536 | 是 | 是 | 是 | 是 | 0.15 / 0.6 |
| `claude_sonnet4_5` | Claude Sonnet 4.5 | 200000 | 64000 | 是 | 是 | 是 | 否 | 3 / 15 |
| `gemini-3-pro-preview` | Gemini 3 Pro Preview | 256000 | 65536 | 是 | 是 | 是 | 是 | 1.25 / 10 |
| `gpt-6.1-sol` | GPT-6.1 Sol | 1050000 | 128000 | 否 | 是 | 是 | 否 | — |
| `deepseek-v4.1-flash-1017` | — | 1000000 | 364000 | 否 | 是 | 是 | 否 | — |

### 图片（7，均为 I2I）

| 模型 id | 上游 publicId | 分组 |
|---|---|---|
| `全新imageV2 (I2I)` | `dec7eaea3e4111f18f2e00163e00a7ab` | I2I |
| `标准图片模型 (I2I)-image` | `d4967573501411f08f2e00163e00a7ab` | I2I |
| `全能图片玩法 (I2I)-image` | `03871877c5d311f08f2e00163e00a7ab` | I2I |
| `Seedream 5.0 pro (I2I)-image` | `455bda95909611f18f2e00163e00a7ab` | I2I |
| `Qwen-Image 2.0 (I2I)` | `49b1c59371d311f08f2e00163e00a7ab` | I2I |
| `万相2.7-image (I2I)` | `03871877c5d311f08f2e00163e00b999` | I2I |
| `自由灵感模版 (I2I)-image` | `zi_you_ling_gan` | I2I |

### 视频（19）

| 模型 id | 上游 publicId | 分组 |
|---|---|---|
| `HappyWan Prime` | `e4f304868d264f7ea27aad193d89e513` | V2V/I2V |
| `HappyWan` | `2e75601ddefd4505ad49ef37b89ab5ae` | V2V/I2V |
| `Wan3.0` | `c890f4b88f2811f18f2e00163e00a7ab` | V2V/I2V |
| `HappyHorse 1.1` | `532b5982430211f18f2e00163e00a7ab123` | V2V/I2V |
| `MiniMax H3` | `9b4c0f6b90a311f18f2e00163e00a7ab` | V2V/I2V |
| `Seedance 2.5` | `f8f07d37946211f18f2e00163e00a7ab` | V2V/I2V |
| `HappyHorse 1.0` | `532b5982430211f18f2e00163e00a7ab` | V2V/I2V |
| `Wan2.7` | `03871877c5d311f08f2e00163e00a777` | V2V/I2V |
| `Wan2.6` | `03871877c5d311f08f2e00163e00a885` | V2V/I2V |
| `Seedance 2.0 mini` | `202e0aa1742e11f18f2e00163e00a7ab` | V2V/I2V |
| `Seedance 2.0 VIP` | `03871877c5d311f08f2e00163e00a784` | V2V/I2V |
| `可灵3.0 Omni` | `03871877c5d311f08f2e00163e00a783` | V2V/I2V |
| `精选视频模型-轻量版` | `ff490416898a11f18f2e00163e00a7ab` | V2V/I2V |
| `精选视频模型` | `ff7bcf77898a11f18f2e00163e00a7ab` | V2V/I2V |
| `精选视频模型-增强版` | `3963f468a05b11f18f2e00163e00a7ab` | V2V/I2V |
| `可灵3.0` | `03871877c5d311f08f2e00163e00a782` | I2V |
| `可灵3.0 Turbo` | `103aebd9742f11f18f2e00163e00a7ab` | I2V |
| `可灵2.5` | `03871877c5d311f08f2e00163e00a985` | I2V |
| `海螺2.3` | `03871877c5d311f08f2e00163e00a781` | I2V |

目录来源与字段推导见 `docs/protocol.md`。

## 登录与续期

`magpie plugin login ddesign` 只有一种方式：

1. **浏览器登录**（oauth 形态：`authorize` 立即返回 `{ url, opened: true, method: "auto", callback }`，由 `callback` 等待登录）：
   - 优先用 `DDESIGN_BROWSER` 指定的浏览器；否则自动查找本机 Chrome / Edge / Chromium。
   - 使用独立的临时配置目录，带 `--no-proxy-server --lang=zh-CN`，打开 `https://d.design/`。
   - 轮询窗口里 `d.design` 域的 Cookie 拼成 Cookie 头，取 `XSRF-TOKEN` 作为 `x-csrf-token`；先用 `GET /api/point/getPoint` 校验登录态，再读 `GET /api/user/getUser` 拿用户名。
   - 登录成功、失败、取消或宿主中断都会关闭窗口；启动超时 30 秒，登录等待上限 5 分钟。
   - 账号 `accountId` 取上游用户名，取不到时用渠道名；`metadata` 只存 `cookie`、`csrf`、`username`。
2. **续期**：堆友使用 Cookie 会话，没有刷新令牌，也没有自动续期端点。Cookie 失效时上游返回 401，宿主根据 `X-Magpie-Sign-In: expired` 提示重新登录；重新执行 `magpie plugin login ddesign` 即可，插件不会后台自动重登。
3. 登录后不会自动领取任何任务、邀请或奖励。

## 额度

- `auth.usage` 调 `GET https://d.design/api/point/getPoint` 读堆豆余额，并尝试 `GET /api/user/getUser` 读用户名与套餐名。
- 额度卡只有一个余额窗口：`{ name: "堆豆", balance, balanceText, unit: "堆豆" }`；`balanceText` 为纯数字文本（不用 `toLocaleString`）。数值剥掉货币符号、千分位与空白，K/M 按 1024 进制换算。
- 套餐名只取上游明确返回的 `effectiveMemberName` / `currentLoginTeam.teamName` / `teamName`，读不到就不显示，不按团队 id 推导。
- 余额接口返回非对象或字段缺失时给文本窗口（如「未提供额度数据」），不造 0 余额。
- 额度没有缓存；每次卡片刷新读一次上游（带 30 秒请求超时与脱敏错误）。
- 卡片动作只有一个：`导出账号`。

## 签到与插件选项

- 签到默认**只领每日签到**（`EVERYDAY_LOGIN`），不消耗积分。先读一次任务列表（`/api/point/queryPointTaskNew`），再领取每日签到；当天已完成返回 `claimed`（+0），没有签到活动返回 `inactive`，无可领取返回 `done`。
- 其余任务（问卷、Agent 体验等）属于风险动作，默认不领取，需要显式开启：插件 options `checkinClaimTasks: true`（别名 `claimTasks: true`）或环境变量 `DDESIGN_CHECKIN_CLAIM_TASKS=1`。开启后只领取未完成的任务；单项失败被忽略，遇到验证码立即中止。
- 遇到 captcha（验证码/滑块/人机验证）时如实返回 `{ outcome: "failed", captcha: true, message }`，不重试、不代解；登录失效返回 `signIn: "expired"`；失败文案经脱敏。
- **导出账号**（动作 `导出账号`）：默认把本渠道账号从 magpie 账号库原样导出到 `~/Downloads/magpie-ddesign-accounts-<时间戳>.json`（动作二次确认、`0600`、Windows ACL 提示）。开启脱敏后导出 `magpie-ddesign-accounts-redacted-<时间戳>.json`：`access` / `refresh` / `cookie` / `csrf` / `token` / `api_key` 等字段非空值替换为 `[REDACTED]`，保留 `accountId` / `uid` / `expires` / `metadata.username`。

插件 options（传给 `DDesignAuthPlugin(ctx, options)`；`package.json` 未声明宿主 UI 选项）：

| option | 默认 | 说明 |
|---|---|---|
| `homeDirectory` | `os.homedir()` | 导出账号时定位 magpie 账号库与 `Downloads` |
| `checkinClaimTasks`（别名 `claimTasks`） | `false` | 签到时是否连同问卷/体验等其余任务一起领取（风险动作） |
| `exportRedact` | `false` | 导出账号时把凭据字段替换为 `[REDACTED]` |

签到、导出与浏览器相关环境变量（进程启动前设置；无需凭据）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `DDESIGN_BROWSER` | 自动查找 Chrome / Edge / Chromium | 浏览器登录可执行文件 |
| `DDESIGN_CHECKIN_CLAIM_TASKS` | 空（关） | `1/true/yes/on` 时开启其余任务领取（等价 `checkinClaimTasks`） |
| `DDESIGN_EXPORT_REDACT` | 空（关） | `1/true/yes/on` 时脱敏导出（等价 `exportRedact`） |

其余超时、重试、冷却与目录缓存变量见上文「超时、重试与并发闸门」。

## 安装与测试

```bash
magpie plugin add github:magpie-provider-Zey/magpie-design
magpie plugin login ddesign
```

仓库是私有的，本机 git 需要具备对应 GitHub 授权，例如先执行 `gh auth login`。上游 `github:baijiu666/magpie-design` 在 2026-12-17 查询为 404，当前以本地 0.3.7 副本冻结维护。

```bash
node --test "tests/*.test.mjs"   # 81 项通过（2026-12-17 本地实测）
node scripts/check.mjs           # 形状 + 语法检查（115 项）
node scripts/doctor.mjs          # 无凭据、无网络自检（28 项）
node scripts/probe-live.mjs      # 默认 dry-run；加 --confirm 才经 3426 shim 发最小探测
```

- `probe-live.mjs` 默认不发请求；只有加 `--confirm` 才经 `http://127.0.0.1:3426`（本机 shim）发一次最小探测，禁止直连 3425；不读凭据，错误脱敏。
- 测试文件共 10 个、81 项离线 mock：`contract`、`errors`、`errors-r3`、`echo-sse`、`resilience`、`media`、`quota`、`export-accounts`、`checkin-export-r3`、`model-ids`（公开 id/显示名/apiId 映射、旧别名、rawId/tell 规则与回显归一）。
- CI 在 `.github/workflows/test.yml` 中运行语法检查与 `node --test`。

## 目录结构

```text
index.mjs                   入口：config / auth / provider 钩子，传 options，挂导出动作
src/context.mjs             渠道常量、登录地址与静态 51 模型目录（文本公开 slug + 上游 apiId）
src/manifest.mjs            读 package.json 的 magpie.providers
src/credential.mjs          从账号库取 Cookie / CSRF；Cookie 的 SHA-256 短哈希作缓存键
src/hooks.mjs               config / models / usage / methods / loader 钩子；聊天与媒体入口
src/echo-model.mjs          JSON/SSE 响应修正：等价 model 归一公开 id、reasoning 双写
src/sse.mjs                 逐行 SSE 变换：跨 chunk、LF/CRLF、多行 data、[DONE] 补齐/停读
src/http.mjs                超时/中止工具：首包、空闲、body 读取、可中断 sleep
src/gate.mjs                每账号并发闸门、最小间隔、429/风控冷却
src/catalog.mjs             目录辅助（apiId 映射、publicModelIdOf 公开 id 归一、等价回声集合）与媒体缓存
src/errors.mjs              错误分类：401/402 证据、429 Retry-After、403 三分类、499/504
src/redact.mjs              错误文案/摘要/头脱敏（cookie、csrf、Bearer/JWT、token、手机号）
src/media.mjs               媒体 API 客户端（图片/视频建任务、详情、轮询、目录）
src/points.mjs              积分接口（余额、任务列表、签到、任务领取）
src/checkin.mjs             签到钩子：默认只签每日；captcha 如实报告
src/export-accounts.mjs     导出账号动作：默认明文，可选脱敏
src/quota.mjs               堆豆余额归一与窗口
src/browser-login.mjs       浏览器登录：找 Chromium、临时配置、读 Cookie
src/browser-runtime.mjs     启动/回收受控浏览器窗口
scripts/check.mjs           形状与语法检查（115 项）
scripts/doctor.mjs          无凭据无网络自检（28 项）
scripts/probe-live.mjs      经 3426 shim 的最小探测；默认 dry-run
tests/*.test.mjs            10 个离线 mock 测试文件（81 项）
docs/protocol.md            协议细节与模型目录来源
docs/parity.md              与网页/接口的行为对齐表
assets/icon.png             README 图标
.github/workflows/test.yml  语法检查 + node --test
NOTICE.md / CHANGELOG.md    来源记录 / 变更记录
```

## 已知限制

- **当前真实上游聊天返回 PARSE_ERROR「响应解析失败」**：2026-12-16 20:40 之前的既有记录就是「响应解析失败」；2026-12-17 经 3426 的验收记录显示 `ddesign/qwen3.8-flash` 非流式返回 502 `api_error: 堆友Agent did not stream: 响应解析失败`，流式返回 200 但没有任何事件或正文（0 事件）。2026-12-17 21:48 重启后复测 `ddesign/kimi-k2.7-code` 仍返回 HTTP 200 `application/json` `{"code":"PARSE_ERROR","success":false,"message":"响应解析失败"}`，上游既有问题仍在，**真机聊天未通过**。
- **回显与公开 id 的实机覆盖**：回显/SSE（等价回声归一公开 id）与公开模型 id 清理已通过本地单测/mock，网关与窗口已重启加载新代码；但 ddesign 上游当前返回 PARSE_ERROR，回显未能在真机验证。宿主 UI 是否不再显示 rawId/tell 小字、真实 429/403 文案与 `Retry-After`、目录接口失败形态、`X-Magpie-Catalog` 宿主是否透出、冷却与并发闸门在真实账号的表现未逐项实测。
- **并发**：`package.json` 未声明 `maxConcurrency`（宿主实测值未知，契约测试要求无实测不写）；本地闸门默认每账号 1 个在途请求 + 250ms 间隔。
- **目录缓存**：媒体目录 5 分钟 TTL；文本 25 模型来自静态目录，不实时刷新；目录失败时按上文 stale 标记兜底。
- **重试边界**：只在输出前重试（网络错误、首包超时、空流、502/503/504）；429 不自动重试，透传 `Retry-After` 并开启本地冷却；媒体建任务不重试。
- **403 改写**：上游 403 不再原样透传正文，改为结构化 JSON + 中文 `hint`（有意偏离）。
- **模型回显**：只把等价回声（目录公开 id、显示名、`apiId`、旧公开 id 别名）归一为目录公开 id，未知或换模型的值透传；真机因上游 PARSE_ERROR 未能验证回显。
- **模型 id**：文本 6 个公开 id 已改干净 slug（`kimi-k2.7-code`、`minimax-m3`、`claude-sonnet-5-bedrock`、`claude-sonnet-5-vertex`、`deepseek-v4-flash-0731`、`gemini-3-pro-preview`），`apiId` 保留上游真实 id；旧公开 id 仍可作请求别名，宿主 UI 是否不再显示 rawId/tell 小字未逐项目检。
- **媒体**：视频参考图/参考视频、图片编辑未接；`自由灵感模版 (I2I)-image` 文本生图上游返回 400「模型约束不存在」，原样透传；视频只实测过 `HappyWan` 文生视频，其它 18 个视频模型未逐一实调；51 个模型未逐一实调。
- **签到**：默认只领每日签到；其余任务需 `checkinClaimTasks` 或 `DDESIGN_CHECKIN_CLAIM_TASKS` 开关；captcha 如实报告不代解。
- **导出账号**：默认仍导出明文凭据到 `~/Downloads`（二次确认、`0600`、Windows ACL 提示）；可用 `exportRedact` 或 `DDESIGN_EXPORT_REDACT=1` 导出脱敏副本。
- **登录**：只支持浏览器 Cookie 登录，没有 API Key 或令牌登录，也没有自动续期；Cookie 失效要重新走浏览器登录。
- **上游冻结**：`github:baijiu666/magpie-design` 已 404，无新版可更新；本地 0.3.7 副本冻结维护，本地补丁集与干净基线由项目内部台账保存（不在仓库内）。
- 细节见 `docs/protocol.md` 与 `docs/parity.md`。

## 许可与来源

MIT，见 [LICENSE](LICENSE)；修改与来源见 [NOTICE.md](NOTICE.md)。变更记录见 [CHANGELOG.md](CHANGELOG.md)。
