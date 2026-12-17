# NOTICE

本仓库基于 **baijiu666/magpie-design** 0.3.7（提交 `6e6a41d`，上游仓库已 404）的本地冻结副本，在其上做第三轮本地打磨与文档整理：

- `src/echo-model.mjs`、`src/sse.mjs`：新增（聊天 JSON/SSE 回显修正、reasoning 双写、SSE 逐行变换）
- `src/http.mjs`、`src/gate.mjs`、`src/catalog.mjs`：新增（超时/中止工具、每账号并发闸门与冷却、媒体目录缓存）
- `src/redact.mjs`：新增（错误文案、摘要与响应头脱敏）
- `src/errors.mjs`、`src/hooks.mjs`、`src/checkin.mjs`、`src/export-accounts.mjs`、`src/media.mjs`、`src/points.mjs`、`src/credential.mjs`、`index.mjs`：错误分类、超时重试、目录缓存接入、签到默认只签每日、脱敏导出、Cookie 哈希缓存键
- `scripts/`：新增 `doctor.mjs`（无凭据无网络自检）、`probe-live.mjs`（默认 dry-run，仅经本机 3426 shim）；`check.mjs` 扩到 107 项
- `tests/`：9 个离线 mock 测试文件共 74 项
- `docs/`、`README.md`、`CHANGELOG.md`、`assets/`、`.gitattributes`、`.github/workflows/test.yml`：协议说明、对齐表与文档整理

本仓库是非官方插件，与 堆友 / D.DESIGN 及其权利人没有隶属或合作关系。接口与模型目录来自 2026-12-16 真实账号访问记录与网页行为；响应只保存字段摘要，不含凭据。

安全说明：

- 插件不内置任何凭据；Cookie 与 `XSRF-TOKEN` 由使用者在 magpie 中通过浏览器登录提供，只保存在 magpie 账号库。
- 错误文案、响应摘要与错误 JSON 经 `src/redact.mjs` 脱敏；目录缓存键使用 Cookie 的 SHA-256 短哈希，不存明文。
- 导出账号默认写入明文凭据（二次确认 + `0600` + Windows ACL 提示）；可改用 `exportRedact` 或 `DDESIGN_EXPORT_REDACT=1` 导出脱敏副本。
- 签到默认只领每日签到，其余任务需显式开启；遇到 captcha 如实报告，不代解验证码。
- 除用户主动触发的聊天、媒体生成、额度/签到/登录请求外，插件不向第三方上报数据，也不发起其它网络连接。

原项目：baijiu666/magpie-design 0.3.7（提交 `6e6a41d`，上游仓库 404，本地冻结），MIT License，版权归原作者所有；本仓库沿用 MIT 许可，全文见 `LICENSE`。新增模块与脚本均为本副本自写，未复制第三方实现，未新增外部依赖。上游名称与商标归其权利人所有。
