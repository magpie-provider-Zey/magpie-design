# NOTICE

本仓库基于 **baijiu666/magpie-design** 0.3.7（提交 `6e6a41d`，上游仓库已 404）的本地冻结副本，在其上做第三轮本地打磨与文档整理，以及第四轮公开模型 id 清理与回显归一：

- `src/context.mjs`：文本 6 个模型公开 id 改干净 slug 与对应显示名（`kimi-k2.7-code`、`minimax-m3`、`claude-sonnet-5-bedrock`、`claude-sonnet-5-vertex`、`deepseek-v4-flash-0731`、`gemini-3-pro-preview`）；`apiId` 保留上游真实 id；4 个改 id 的模型用 `aliases` 记录旧公开 id；能力、上下文、费用等元数据不变
- `src/catalog.mjs`、`src/echo-model.mjs`、`src/hooks.mjs`：新增 `publicModelIdOf` 归一公开 id；`apiIdOf` / `catalogModelOf` / `staticMediaModelOf` / `equivalentEchoModelSet` 支持 `aliases` 别名与 `::` 前缀；等价回声统一归一为目录公开 id（gateway 传 `apiId` 时也是公开 id），未知值与真实换模型透传
- `src/echo-model.mjs`、`src/sse.mjs`：新增（聊天 JSON/SSE 回显修正、reasoning 双写、SSE 逐行变换）
- `src/http.mjs`、`src/gate.mjs`、`src/catalog.mjs`：新增（超时/中止工具、每账号并发闸门与冷却、媒体目录缓存）
- `src/redact.mjs`：新增（错误文案、摘要与响应头脱敏）
- `src/errors.mjs`、`src/hooks.mjs`、`src/checkin.mjs`、`src/export-accounts.mjs`、`src/media.mjs`、`src/points.mjs`、`src/credential.mjs`、`index.mjs`：错误分类、超时重试、目录缓存接入、签到默认只签每日、脱敏导出、Cookie 哈希缓存键
- `scripts/`：新增 `doctor.mjs`（无凭据无网络自检）、`probe-live.mjs`（默认 dry-run，仅经本机 3426 shim）；`check.mjs` 扩到 115 项、`doctor.mjs` 28 项（含公开 id/显示名/apiId、旧 id 不入表、rawId/tell 与 README 同步检查）
- `tests/`：10 个离线 mock 测试文件共 81 项（含 `model-ids.test.mjs` 7 项：公开 id 映射、rawId/tell、旧别名与 apiId 输入回显归一）
- `docs/`、`README.md`、`CHANGELOG.md`、`assets/`、`.gitattributes`、`.github/workflows/test.yml`：协议说明、对齐表与文档整理

本仓库是非官方插件，与 堆友 / D.DESIGN 及其权利人没有隶属或合作关系。接口与模型目录来自 2026-12-16 真实账号访问记录与网页行为；响应只保存字段摘要，不含凭据。

安全说明：

- 插件不内置任何凭据；Cookie 与 `XSRF-TOKEN` 由使用者在 magpie 中通过浏览器登录提供，只保存在 magpie 账号库。
- 错误文案、响应摘要与错误 JSON 经 `src/redact.mjs` 脱敏；目录缓存键使用 Cookie 的 SHA-256 短哈希，不存明文。
- 导出账号默认写入明文凭据（二次确认 + `0600` + Windows ACL 提示）；可改用 `exportRedact` 或 `DDESIGN_EXPORT_REDACT=1` 导出脱敏副本。
- 签到默认只领每日签到，其余任务需显式开启；遇到 captcha 如实报告，不代解验证码。
- 除用户主动触发的聊天、媒体生成、额度/签到/登录请求外，插件不向第三方上报数据，也不发起其它网络连接。

原项目：baijiu666/magpie-design 0.3.7（提交 `6e6a41d`，上游仓库 404，本地冻结），MIT License，版权归原作者所有；本仓库沿用 MIT 许可，全文见 `LICENSE`。新增模块与脚本均为本副本自写，未复制第三方实现，未新增外部依赖。上游名称与商标归其权利人所有。
