// No-token self-check: validates manifest, entry hooks, model catalog and local files.
// Never reads credentials, never opens a socket, never calls an upstream service.

import { existsSync, readFileSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { DEFAULT_MAX_CONCURRENCY, DEFAULT_MIN_INTERVAL_MS } from "../src/gate.mjs"

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..")
const failures = []
let passed = 0

function check(condition, label, reason) {
  if (condition) {
    passed += 1
    console.log(`✓ ${label}`)
  } else {
    failures.push(`${label} ｜ ${reason}`)
    console.log(`✗ ${label}`)
  }
}

const [major, minor] = process.versions.node.split(".").map(Number)
check(major > 24 || (major === 24) || (major === 22 && minor >= 19), `Node ${process.versions.node} 满足 engines ^22.19.0 || >=24.0.0`, "升级 Node")

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"))
check(/^\d+\.\d+\.\d+$/u.test(pkg.version ?? ""), `版本 ${pkg.version} 是语义化版本`, "package.json version")
check(Boolean(pkg.magpie?.name), "magpie.name 存在", "magpie.name")
const providerIds = Object.keys(pkg.magpie?.providers ?? {})
check(providerIds.length === 1 && providerIds[0] === "ddesign", "清单只有 ddesign 渠道", `实际 ${providerIds.join(",")}`)
for (const id of providerIds) {
  const provider = pkg.magpie.providers[id]
  const missing = ["name", "website", "icon", "subscription", "systemPrompt"].filter((field) => !provider[field])
  check(missing.length === 0, `providers.${id} 字段齐全`, `缺 ${missing.join("、")}`)
}
check(typeof pkg.scripts?.test === "string" && typeof pkg.scripts?.check === "string" && typeof pkg.scripts?.doctor === "string", "package.json 有 test / check / doctor 脚本", "package.json scripts")
check(Array.isArray(pkg.files) && ["src", "scripts", "docs", "NOTICE.md", "README.md"].every((entry) => pkg.files.includes(entry)), "package.json files 覆盖 src/scripts/docs/NOTICE", "package.json files")

const requiredFiles = [
  "index.mjs",
  "README.md",
  "CHANGELOG.md",
  "NOTICE.md",
  "LICENSE",
  "docs/protocol.md",
  "docs/parity.md",
  "scripts/check.mjs",
  "scripts/doctor.mjs",
  "scripts/probe-live.mjs",
  "src/errors.mjs",
  "src/hooks.mjs",
  "src/echo-model.mjs",
  "src/sse.mjs",
  "src/http.mjs",
  "src/gate.mjs",
  "src/catalog.mjs",
  "src/redact.mjs",
  "src/checkin.mjs",
  "src/export-accounts.mjs",
]
const missingFiles = requiredFiles.filter((file) => !existsSync(join(ROOT, file)))
check(missingFiles.length === 0, `关键文件齐全（${requiredFiles.length} 个）`, `缺 ${missingFiles.join("、")}`)
const testFiles = existsSync(join(ROOT, "tests")) ? readdirSync(join(ROOT, "tests")).filter((name) => name.endsWith(".test.mjs")) : []
check(testFiles.length >= 5, `测试文件 ${testFiles.length} 个`, "tests/*.test.mjs")

let plugin = null
let loadError = null
try {
  const entry = pathToFileURL(join(ROOT, "index.mjs")).href
  const loaded = await import(entry)
  const factoryName = Object.keys(loaded).find((name) => typeof loaded[name] === "function" && /Plugin$/u.test(name))
  plugin = await loaded[factoryName]({ client: {} }, {})
} catch (error) {
  loadError = error
}
check(Boolean(plugin), "入口在空参数下可加载", loadError ? String(loadError.message ?? loadError) : "没有返回插件对象")
if (plugin) {
  check(typeof plugin.config === "function", "config 钩子存在", "config")
  check(typeof plugin.auth?.loader === "function", "auth.loader 钩子存在", "auth.loader")
  check(typeof plugin.auth?.checkin === "function", "auth.checkin 钩子存在", "auth.checkin")
  check(typeof plugin.auth?.usage === "function", "auth.usage 钩子存在", "auth.usage")
  check(typeof plugin.auth?.action === "function", "auth.action 钩子存在", "auth.action")
  const labels = (plugin.auth?.methods ?? []).map((method) => method.label)
  check(labels.length > 0 && labels.every((label) => !/夸克|quark|chrome|edge/iu.test(label)), `登录方式 ${labels.join("、")} 标签中性`, "登录 label")
  check(plugin.auth?.provider === "ddesign", "auth.provider 与清单一致", String(plugin.auth?.provider))
  check(plugin.auth?.maxConcurrency === undefined, "未声明无实测依据的 maxConcurrency", "实测前不写 maxConcurrency")

  const models = typeof plugin.provider?.models === "function" ? await plugin.provider.models() : {}
  const entries = Object.entries(models)
  const byKind = { text: 0, image: 0, video: 0 }
  for (const [, entry] of entries) {
    if (entry.capabilities?.output?.image) byKind.image += 1
    else if (entry.capabilities?.output?.video) byKind.video += 1
    else byKind.text += 1
  }
  check(entries.length === 51, `模型总数 ${entries.length}（期望 51）`, "25 文本 + 7 图片 + 19 视频")
  check(byKind.text === 25 && byKind.image === 7 && byKind.video === 19, `分类 文本 ${byKind.text} / 图片 ${byKind.image} / 视频 ${byKind.video}`, "期望 25 / 7 / 19")
  check(new Set(entries.map(([, entry]) => entry.id)).size === entries.length, "模型 id 唯一", "重复 id")
  check(entries.filter(([, entry]) => entry.capabilities?.output?.image).every(([id]) => /image/iu.test(id)), "图片模型 id 均含 image", "宿主供图判据")
  check(entries.filter(([, entry]) => entry.capabilities?.output?.video).every(([, entry]) => entry.capabilities.input.image === true), "视频模型均声明 input.image", "I2V/V2V 首帧输入")
  check(entries.filter(([, entry]) => entry.capabilities?.output?.text).every(([, entry]) => entry.limit?.context > 0 && entry.limit?.output > 0), "文本模型 limit 齐全", "context/output")
  const idKeyOf = (value) => String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "")
  const textEntries = entries.filter(([, entry]) => entry.capabilities?.output?.text)
  check(textEntries.every(([, entry]) => entry.name && idKeyOf(entry.name).includes(idKeyOf(entry.id))), "文本模型显示名包含模型 id 字母数字（rawId 规则）", "显示名需含 id 字母数字")
  const displayNames = entries.map(([, entry]) => entry.name || entry.id)
  check(new Set(displayNames).size === displayNames.length, "模型显示名互不重复（tell 规则）", "同渠道重名会露出原始 id 小字")
  const legacyIds = ["moonshot/kimi-k2.7-code", "MiniMax/MiniMax-M3", "bedrock/claude-sonnet-5", "vertex/claude-sonnet-5"]
  check(legacyIds.every((id) => !entries.some(([key]) => key === id)), "旧公开 id 不列在模型表", "旧 id 只作请求别名")
  const expectedApiIds = {
    "kimi-k2.7-code": "moonshot/kimi-k2.7-code",
    "minimax-m3": "MiniMax/MiniMax-M3",
    "claude-sonnet-5-bedrock": "bedrock/claude-sonnet-5",
    "claude-sonnet-5-vertex": "vertex/claude-sonnet-5",
    "deepseek-v4-flash-0731": "deepseek-v4-flash-0731",
    "gemini-3-pro-preview": "gemini-3-pro-preview",
  }
  check(Object.entries(expectedApiIds).every(([id, apiId]) => entries.find(([key]) => key === id)?.[1]?.apiId === apiId), "6 个清理模型公开 id 映射上游 apiId", "id/apiId 映射")
}

console.log("")
console.log("可调参数（无需凭据）：")
console.log(`  DDESIGN_MAX_CONCURRENCY=1              默认 ${DEFAULT_MAX_CONCURRENCY}（清单未声明，本地闸门）`)
console.log(`  DDESIGN_MIN_INTERVAL_MS=250            默认 ${DEFAULT_MIN_INTERVAL_MS}`)
console.log("  DDESIGN_FIRST_PACKET_TIMEOUT_MS=60000  DDESIGN_STREAM_IDLE_TIMEOUT_MS=120000  DDESIGN_REQUEST_TIMEOUT_MS=30000")
console.log("  DDESIGN_MAX_RETRIES=1  DDESIGN_RETRY_BACKOFF_MS=300  DDESIGN_CATALOG_TTL_MS=300000")
console.log("  DDESIGN_RATE_LIMIT_COOLDOWN_MS=60000  DDESIGN_RISK_COOLDOWN_MS=600000  DDESIGN_MAX_COOLDOWN_MS=1800000")
console.log("  DDESIGN_CHECKIN_CLAIM_TASKS=0  DDESIGN_EXPORT_REDACT=0  DDESIGN_BROWSER=<chrome|edge path>")
console.log("")
console.log(`通过 ${passed} · 失败 ${failures.length}`)
if (failures.length) {
  console.log("")
  for (const failure of failures) console.log(`  - ${failure}`)
  process.exit(1)
}
