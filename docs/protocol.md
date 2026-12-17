# 堆友Agent 协议与模型目录

来源：2026-12-16 真实账号读取 `GET https://d.design/api/agent/v1/models`（25 条文本模型）与 `POST https://d.design/api/agent/v1/aigc/model/listIntegrateModel/new`（I2I 7 条、V2V 15 条、I2V 19 条，按 publicId 去重为 26 个媒体模型）。响应只存字段摘要，不存凭据。2026-12-17 第三轮本地打磨后，补充响应修正、错误分类、超时重试、并发闸门、目录缓存与选项说明。

## 模型目录

- 文本 25 条：对外公开 id 为干净 slug（与显示名一一对应，显示名字母数字包含 id 字母数字，避免宿主前端 rawId/tell 露出原始 id 小字）：`kimi-k2.7-code`（Kimi K2.7 Code，apiId `moonshot/kimi-k2.7-code`）、`minimax-m3`（MiniMax-M3，apiId `MiniMax/MiniMax-M3`）、`claude-sonnet-5-bedrock`（Claude Sonnet 5 (Bedrock)，apiId `bedrock/claude-sonnet-5`）、`claude-sonnet-5-vertex`（Claude Sonnet 5 (Vertex)，apiId `vertex/claude-sonnet-5`）、`deepseek-v4-flash-0731`（DeepSeek V4 Flash 0731）、`gemini-3-pro-preview`（Gemini 3 Pro Preview）与其余 19 条；`apiId` / `api.id` 保留上游真实 `value`（如 `claude-sonnet-5`、`gpt-6.1-sol`），`limit.context = maxContextLength`，`limit.output = maxOutputLength`；`capabilities.toolcall = toolCall`，`reasoning`，`input.image/video` 按 `inputModalities`（`multimodal` 作并集）；`capabilities.temperature = supportsTemperature`；有 `costInput`/`costOutput` 时写 `cost: { input, output }`（每百万 token USD），不再把 `costInput` 冒充 `rate`。
- 图片 7 条（I2I）：`api.id` = 上游 `publicId`；键 = 上游 `name` + ` (I2I)`，其中 4 个不含 `image` 的键追加 `-image`（宿主供图判据要求 id 含 `image`）；`capabilities.output = { image: true, text: false }`；`limit` 省略。
- 视频 19 条：按 `publicId` 合并 V2V/I2V 重复行（原 34 行 -> 19 个模型）；键/显示名 = 上游 `name`；`capabilities.output = { video: true, text: false }`，`input.image` 全部为 true（I2V 首帧或 V2V 参考图），`input.video` 按 V2V `refUploadConfig.supportedTypes` 含 `VIDEO` 置 true（15 个）；`limit` 省略。
- 旧键兼容：`src/catalog.mjs` 的 `apiIdOf` / `catalogModelOf` 同时接受公开 id、显示名、`apiId`、`aliases`（旧公开 id，如 `moonshot/kimi-k2.7-code`、`MiniMax/MiniMax-M3`、`bedrock/claude-sonnet-5`、`vertex/claude-sonnet-5`）、带 ` (V2V)/(I2V)/(I2I)` 的旧键与 `-image` 后缀，映射回 `apiId`（`::` 前缀按上游旧格式切分后继续映射）。
- 成本点（堆豆，2026-12-16 目录 `pointRule`）：图片 10 / 25 / 60；视频 14–90（最便宜 HappyWan I2V 14）。本插件不把堆豆写进 `cost`（宿主 cost 是 USD/百万 token）。

## 端点

| 宿主请求 | 上游 | 说明 |
|---|---|---|
| `POST /v1/chat/completions` | `https://d.design/api/agent/v1/chat/completions` | Cookie + `x-csrf-token`；`model` 经 `apiId` 映射；`tools`/`tool_choice` 原样转发；成功响应经回显/SSE 修正后返回 |
| `POST /v1/images/generations` | `listIntegrateModel/new` + `records/integrateGenerate` + `records/detail` | `size` 归一到模型 `whConfig` 的 ratio/clarity；模型只支持 2K 时自动用 `resolutionConfig.defaultValue`/允许值；返回 `{created, data:[{url}]}` 与 `X-Magpie-Catalog` |
| `GET /v1/videos/{id}` | `records/detail?publicId=` | `state/status` 映射 `queued` / `in_progress` / `completed` / `failed`，带 `progress` |
| `GET /v1/videos/{id}/content` | `worksItems[].fileWaterId` 经 `/api/asset/preview` | 返回视频字节与上游 `content-type`（按 idle 超时守卫流），不是 302 |
| `POST /v1/images/edits` | 不转发 | 明确 400 |
| 其它未实现端点 | 不转发 | 501 `not_implemented` |

## 聊天响应修正（`src/echo-model.mjs` + `src/sse.mjs`）

- **model 回显**：仅当上游 `model` 与请求模型**等价**时（目录公开 id、显示名、apiId、`aliases` 旧公开 id；忽略大小写）归一为目录**公开 id**；
  请求 `body.model` 是 `api.id`（gateway 传 apiId）时同样归一为公开 id（如 `moonshot/kimi-k2.7-code` → `kimi-k2.7-code`），
  未知值、缺失值或另一个模型名一律透传，不掩盖真实换模型。
- **reasoning 双写**：`choices[].message`、`choices[].delta` 与根对象的 `reasoning_content` ↔ `reasoning` 互为副本；
  两边都有不同值时保持原文不动。
- **SSE**：逐行解析、跨 chunk 缓冲，原样保留 LF / CRLF 与空行；连续 `data:` 行按 SSE 规范以 `\n` 拼接后再解析 JSON
  （改写的帧压成单行 `data: <json>`，未改写的帧逐行原样输出）；注释行（`: ...`）、`event:` 等非 data 行保留。
- **`[DONE]`**：流内已出现 `[DONE]` 后停止转发后续事件；若已转发过数据事件但流内缺 `[DONE]`，在流结束时补 `data: [DONE]` + 空行
  （沿用流的换行风格）；空流或无数据事件不补。
- 非流式 JSON 回合同样应用 model 回显与 reasoning 双写；改写后删除 `content-length` 由运行时重算。

## 错误分类与透传（`src/errors.mjs` + `src/redact.mjs`）

- **401**：有登录失效证据（code/文案）才写 `X-Magpie-Sign-In: expired`，裸 401 不写；正文原样透传。
- **402**：原样透传正文并写 `X-Magpie-Sign-In: kept`。
- **403**：拆三类并返回结构化 JSON `{ error: { message, type: "permission_error", code, hint, status: 403 } }`：
  - `content_filtered`：文案命中内容审核/违规/敏感/不合规等；中文提示改提示词或附件。
  - `risk_control`：文案命中风控/频繁/人机验证/滑块/限流等；中文提示降低并发并等待冷却；同时开启本地风控冷却。
  - `permission_denied`：其余（无权限/未开通/会员等）；中文提示确认账号权限或换模型。
  上游原文与提示拼在 `message`，`hint` 单列，`code` 为分类名。
- **429**：解析 `Retry-After`（秒数、小数、HTTP 日期；`retry-after-ms` 优先）为毫秒；原样透传正文与响应头（含 `Retry-After`），
  并按账号开启本地冷却（无 `Retry-After` 时用默认 60 秒，封顶 30 分钟）。冷却期内新请求不发上游，直接返回
  429 `{ error: { code: "account_cooldown", type: "rate_limit_error", message, status: 429 } }` 与整数秒 `Retry-After`。
- **499 / 504**：`AbortError` → 499 `request_aborted`（客户端中断）；`TimeoutError` → 504 `upstream_timeout`。连通错误 → 502。
- **其它非 2xx（404/429 未解析到/5xx 等）**：状态码、正文与关键头原样透传；HTTP 200 业务错误按语义转码并保留上游原文。
- **脱敏**：`redactText` 应用于生成的错误文案、`usage` 错误与响应摘要；上游原始正文（透传证据）不改写。规则覆盖
  `cookie:` 整行、`csrf`/`x-csrf-token`、`authorization`/`access_token`/`refresh_token`/`token`/`password`/`secret`/`api_key`、
  `Bearer`/`Basic`、JWT、`sk-`/`key-` 形态令牌、手机号中段。`redactHeaders` 将敏感头替换为 `[REDACTED]`。

## 超时、重试与并发闸门（`src/http.mjs` + `src/gate.mjs`）

- **超时**：聊天首包（响应头或首个流分片）默认 60 秒；响应体分片之间与 SSE 空闲默认 120 秒；媒体/积分 JSON 请求默认 30 秒。
  超时统一为 `TimeoutError`，SSE 空闲超时会让已返回的流以 `TimeoutError` 报错。
- **重试（仅输出前）**：聊天在尚未向宿主输出任何分片/正文前，对网络错误、首包超时、空流、502/503/504 重试（默认 1 次，
  线性退避 300ms×次数）。一旦已经转发首个分片，中途断流或空闲超时直接向宿主报错，不重试。429 不自动重试。媒体建任务
  （`integrateGenerate` / `integrateGenerateVideo`）可能扣堆豆，**不重试**；媒体查询/目录请求同样不自动重试，由宿主重试。
- **并发闸门**：每账号一个闸门（loader 实例内）；默认 `maxConcurrency = 1`、`minIntervalMs = 250`。聊天占位从发请求起
  持续到响应体结束/取消；媒体每次 HTTP 调用占位到正文读完。`package.json.magpie.providers.ddesign` 不声明 `maxConcurrency`
  （宿主实测值未验证）。
- **冷却**：429 → 按 `Retry-After` 或默认 60 秒；403 风控 → 10 分钟起、连续风控指数退避、封顶 30 分钟；成功响应清零风控连击。
  冷却状态在 loader 实例内（每账号），不落盘。

## 目录缓存（`src/catalog.mjs`）

- 媒体目录 `listIntegrateModel/new` 按账号 Cookie 的 SHA-256 短哈希为键缓存；TTL 默认 5 分钟（`DDESIGN_CATALOG_TTL_MS`）。
- 同一 key 并发请求 single-flight，共享一次上游请求；成功后刷新 last-good。
- 过期刷新失败：有 last-good 则返回旧目录并标 `stale`（响应头 `X-Magpie-Catalog: last-good-stale`），失败本身不写入缓存，
  下一次请求仍会尝试刷新；无 last-good 时抛给调用方。
- 目录获取失败且静态 51 模型目录里有该媒体模型：用静态条目兜底但**显式标 stale**（`static-stale`），图片不传约束模型、
  按请求 `size` 或默认 1024×1024 发送；目录成功但模型缺失而静态目录有时标 `static-unconfirmed`；都缺失标 `catalog-miss` / `catalog-unavailable`。
- 上游目录返回的模型若带 `whConfig` 约束，仍按原有逻辑归一 ratio/clarity 与尺寸。

## 签到与账号导出

- 签到（`src/checkin.mjs`）：读 `queryPointTaskNew` 一次；总是尝试每日签到（`EVERYDAY_LOGIN`）。问卷、Agent 体验等其余任务
  属于风险动作，默认不领取，需插件选项 `checkinClaimTasks: true` 或 `DDESIGN_CHECKIN_CLAIM_TASKS=1`。签到不消耗积分。
  上游返回 captcha（验证码/滑块/人机验证）时返回 `{ outcome: "failed", captcha: true, message: "堆友签到需要人机验证（captcha），插件不代解验证码；请打开 https://d.design 手动完成签到" }`，
  不重试也不尝试绕过；登录失效返回 `signIn: "expired"`；失败文案经脱敏。
- 导出账号（`src/export-accounts.mjs`）：默认把 `plugin-auth.json` 中本渠道账号原样导出到
  `~/Downloads/magpie-ddesign-accounts-<时间戳>.json`（动作二次确认、`0600`、Windows 提示 ACL）。选项 `exportRedact: true`
  或 `DDESIGN_EXPORT_REDACT=1` 时导出脱敏副本 `...-accounts-redacted-<时间戳>.json`：`access`/`refresh`/`cookie`/`csrf`/
  `token`/`api_key` 等字段非空值替换为 `[REDACTED]`，保留 `accountId`/`uid`/`expires`/`metadata.username`。

## 真实账号实测（2026-12-16，ddesign / 拾趣的思维链头脑豆，初始 464 堆豆）

- 聊天工具（`qwen3.8-flash`，`get_weather(city)`）：非流式 200，`finish_reason: tool_calls`，参数 `{"city": "上海"}`；带 `role:"tool"` 结果回传第二轮 200，`finish_reason: stop`，回答「上海当前温度 23°C」；流式请求出现 `delta.tool_calls` 分片与 `finish_reason: tool_calls`。
- 图片：`万相2.7-image (I2I)` 经 `/v1/images/generations`（size 1024x1024）200，约 14s，返回 `data[0].url`，扣 10 堆豆（464 → 454）；`自由灵感模版 (I2I)-image` 上游 400「模型约束不存在」（原样透传，未屏蔽）。
- 视频：`HappyWan` 经 `POST /v1/videos` 返回 200 `{id:"1mPL1ASJ5q", object:"video", status:"queued", progress:0}`；轮询 `GET /v1/videos/1mPL1ASJ5q` 先返回 `in_progress`，约 4 分钟后返回 `completed` / `progress:100`；`GET /v1/videos/1mPL1ASJ5q/content` 返回 200 `video/mp4`、2,418,310 字节（MP4 `ftyp` 头），积分保持 444（该任务 `costPoint=0`、`isVipTrial=true`）。
- 余额：`auth.usage` 返回 `{name:"堆豆", balance:464, balanceText:"464"}`。

## 未验证 / 已知问题

- 2026-12-17 第三轮改动只在本机单测/mock 与临时副本补丁重放上验证；未重载插件、未发真实上游请求（真实 429/403 文案、SSE 行为、
  目录接口失败形态、sign-in 头在宿主的作用均未复测）。
- 视频参考图/参考视频、图片编辑未实现；其它视频模型未逐一提交（仅实测 `HappyWan` T2V）。
- `自由灵感模版 (I2I)` 文本生图上游 400；如上游提供模板参数可再接入。
- 宿主并发上限、上游真实换模型回显值未实测，回显规则按目录等价集合保守处理。
