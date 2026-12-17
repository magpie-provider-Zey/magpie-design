# 与堆友Agent 网页/接口的行为对齐

| # | 维度 | 上游行为 | 插件行为 | 差距 | 结论 |
|---|---|---|---|---|---|
| 1 | 登录态 | 浏览器 Cookie + `x-csrf-token` | 浏览器登录读 Cookie/CSRF 存 metadata | 无 | 已对齐 |
| 2 | 会话 | 请求级聊天，无服务端会话 ID | 透传 messages，无状态 | 无 | 已对齐 |
| 3 | 流式 | SSE `chat.completion.chunk` | 逐行 SSE 变换：跨 chunk、保留 LF/CRLF/空行、多行 data 拼接、[DONE] 补齐/停读；首包 60s / 空闲 120s 超时 | 合成 [DONE] 为插件补发；真实上游流细节未复测 | 已对齐（mock 验证） |
| 4 | 历史与上下文 | 25 个文本模型，各自 maxContextLength | 按上游字段写 limit，不改写历史 | 无 | 已对齐 |
| 5 | 附件 | 图片/视频按 inputModalities | 透传 image_url/video_url；文件由宿主拍平 | 文件内容不到上游 | 宿主限制 |
| 6 | thinking | reasoning 字段与 reasoning_content | 保留上游字段并双写 `reasoning_content` ↔ `reasoning`（message/delta/根） | 上游两者都给且不同值时保持原样 | 已对齐（mock 验证） |
| 7 | 模型目录 | `/models` 25 文本 + 集成媒体 26 唯一模型 | 静态 25 + 7 + 19 共 51；文本公开 id 为干净 slug、`apiId` 保留上游真实 id、旧公开 id 作请求别名；媒体目录 TTL 5 分钟 + single-flight + last-good，失败不缓存，静态兜底标 stale（`X-Magpie-Catalog`） | 文本目录不实时刷新；目录变更需重生成；媒体 id 仍保留上游 name/publicId（图片含 `-image` 满足宿主供图） | 部分对齐（媒体已缓存） |
| 8 | 工具调用 | Chat 原生 tools/tool_choice | 原样转发；流式/非流式 tool_calls、role:"tool"、finish_reason 保留 | 无 | 已对齐（实测） |
| 9 | 图片/视频生成 | `integrateGenerate` / `integrateGenerateVideo` + detail 轮询 | `/v1/images/generations`、`/v1/videos` CRUD + content 字节；建任务不重试 | 参考图/视频输入与 edits 未接 | 部分对齐（实测文生图/文生视频） |
| 10 | 额度 | `/api/point/getPoint` 堆豆余额 | 余额窗口 `balance` + `balanceText`，签到任务走 checkin | 无总量字段 | 已对齐 |
| 11 | 错误与重试 | 401/402/429/5xx 原文 | 401 有证据 expired、裸 401 不写；402 kept；429 解析并透传 Retry-After（秒/HTTP 日期）并账号冷却；403 拆 risk/content/permission + 中文 hint；499/504 分类；文案脱敏；仅输出前重试，429 不重试 | 403 由原文透传改为结构化 JSON（有意 deviation） | 有意偏离（已测） |
| 12 | 模型回显 | 上游可能回显目录显示名/apiId | 只把等价回声（目录公开 id、显示名、apiId、旧公开 id 别名）归一为目录公开 id（请求为 apiId 时也是公开 id）；未知/换模型透传 | 上游真实回显值未实测 | 已对齐（保守策略） |
| 13 | 并发与风控 | 上游限流/风控按账号 | 本地闸门默认 1 并发 + 250ms 间隔；429 按 Retry-After、403 风控指数退避（封顶 30 分钟）冷却 | 宿主 maxConcurrency 实测值未知，未写清单 | 已对齐（本地闸门） |
| 14 | 签到 | 每日登录 + 问卷/体验等任务 | 默认只领每日签到；其余任务需 options/env 开关；captcha 如实报告不代解；不消耗积分 | 上游任务条件未逐一复测 | 已对齐（保守默认） |
| 15 | 账号导出 | —（插件附加动作） | 默认明文凭据导出（二次确认 + 0600 + ACL 提示）；可选脱敏导出 `[REDACTED]` | 默认仍为明文文件 | 已说明 + 可脱敏 |
| 16 | 观测/自检 | — | `scripts/check.mjs`、`doctor.mjs`（无凭据无网络）、`probe-live.mjs`（默认 dry-run，仅 3426 shim） | 实机探测需 `--confirm` 且消耗额度 | 已对齐 |
