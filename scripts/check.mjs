import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const ROOT = resolve(process.argv[2] ?? ".")
const failures = []
const checks = []

function expect(condition, label, reason) {
  checks.push({ label, ok: Boolean(condition) })
  if (!condition) failures.push(`${label} ｜ ${reason}`)
}

const pkgPath = join(ROOT, "package.json")
expect(existsSync(pkgPath), "package.json 存在", "插件必须是 npm 包")
const pkg = existsSync(pkgPath) ? JSON.parse(readFileSync(pkgPath, "utf8")) : {}
const magpie = pkg.magpie ?? {}
const providers = magpie.providers ?? {}
const providerIds = Object.keys(providers)

expect(pkg.type === "module", "type 是 module", "magpie 用 import() 加载")
expect(/^\d+\.\d+\.\d+/.test(pkg.version ?? ""), "version 是语义化版本", "否则更新检测失效")
expect(Boolean(magpie.name), "magpie.name 存在", "已安装列表要显示")
expect(/[\u3400-\u9fff]/.test(magpie.name ?? "") && /[A-Za-z]/.test(magpie.name ?? ""), "magpie.name 是中文 + English", "只写一种语言，另一种语言搜不到")
expect(String(magpie.icon ?? "").startsWith("data:image/") || String(magpie.icon ?? "").startsWith("https://"), "magpie.icon 是 data URI 或 https", "其它形式会被丢弃")
expect(String(magpie.icon ?? "").length <= 1_572_864, "magpie.icon ≤ 1MB", "超限会被丢弃")
expect(magpie.carries === undefined, "无已作废的 magpie.carries", "宿主不读这个字段")
if (magpie.maxConcurrency !== undefined) {
  expect(Number.isInteger(magpie.maxConcurrency) && magpie.maxConcurrency >= 1 && magpie.maxConcurrency <= 1000, "magpie.maxConcurrency 是 1–1000 整数", "超出范围会被忽略")
}

expect(providerIds.length > 0, "有 magpie.providers", "渠道元数据唯一来源")
for (const id of providerIds) {
  const provider = providers[id]
  expect(provider.id === id, `providers.${id}.id 与键一致`, "id 要同时用于账号库与路由")
  const missing = ["name", "website", "icon", "subscription", "systemPrompt"].filter((field) => !provider[field])
  expect(missing.length === 0, `providers.${id} 字段齐全`, `缺少 ${missing.join("、")}`)
  expect(String(provider.icon ?? "").startsWith("data:image/") || String(provider.icon ?? "").startsWith("https://"), `providers.${id}.icon 是 data URI 或 https`, "其它形式会被丢弃")
  expect(typeof provider.systemPrompt?.source === "string" && provider.systemPrompt.source.length > 0, `providers.${id}.systemPrompt.source 存在`, "首行必须写明来源或标注未核实")
}

const entry = pkg.main ?? pkg.exports?.["."]?.import ?? pkg.exports?.["."] ?? "index.mjs"
const entryPath = join(ROOT, String(entry))
expect(existsSync(entryPath), `入口存在：${entry}`, "加载不到插件")

let pluginFns = []
if (existsSync(entryPath)) {
  try {
    const loaded = await import(pathToFileURL(entryPath).href)
    pluginFns = Object.entries(loaded).filter(([, value]) => typeof value === "function" && /Plugin$/.test(value.name ?? ""))
    expect(pluginFns.length > 0, "至少导出一个 XxxPlugin 函数", "没有插件函数等于不加载")
  } catch (error) {
    expect(false, "入口能被 import", String(error?.message ?? error))
  }
}

for (const [name, factory] of pluginFns) {
  try {
    const hooks = await factory({ client: {} })
    const shape = ["config", "auth", "provider", "chat.headers"].filter((key) => hooks?.[key] !== undefined)
    expect(shape.length > 0, `${name} 返回钩子`, "一个都没有就不是插件")
    if (hooks?.auth) {
      expect(typeof hooks.auth.provider === "string" && hooks.auth.provider.length > 0, `${name}.auth.provider 存在`, "账号库要按 provider 存")
      expect(providers[hooks.auth.provider] !== undefined, `${name}.auth.provider 在清单里`, "清单与代码不一致")
      const labels = (hooks.auth.methods ?? []).map((method) => method.label)
      expect(labels.length > 0, `${name} 至少一个登录方式`, "没有登录入口")
      expect(labels.every((label) => !/夸克|quark|chrome|edge/i.test(label)), `${name} 登录 label 不含浏览器名`, "label 要中性")
    }
  } catch (error) {
    expect(false, `${name} 能在空参数上加载`, String(error?.message ?? error))
  }
}

const sources = []
const walk = (dir) => {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".git", "native", "tests"].includes(item.name)) continue
    const full = join(dir, item.name)
    if (item.isDirectory()) walk(full)
    else if (/\.(mjs|js|cjs)$/.test(item.name) && !item.name.startsWith("check")) sources.push(full)
  }
}
walk(ROOT)

for (const file of sources) {
  const text = readFileSync(file, "utf8")
  expect(!/C:\\\\Users\\\\[A-Za-z0-9._-]+\\\\/.test(text), `${file.split(/[\\/]/).slice(-1)[0]} 无硬编码本机用户路径`, "换机器会失败")
  expect(!/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./.test(text), `${file.split(/[\\/]/).slice(-1)[0]} 无硬编码 JWT`, "看起来像真的 token")
  for (const provider of Object.values(providers)) {
    const display = provider.name
    if (display && display.length >= 3) {
      expect(!text.includes(display), `${file.split(/[\\/]/).slice(-1)[0]} 不写死渠道名「${display}」`, "渠道名只能在清单")
    }
  }
}

// --- round-3 (2026-12-17): engineering scripts, new modules, syntax, docs ---

for (const scriptName of ["test", "check", "doctor"]) {
  expect(
    typeof pkg.scripts?.[scriptName] === "string" && pkg.scripts[scriptName].length > 0,
    `package.json 有 ${scriptName} 脚本`,
    "工程脚本缺失",
  )
}
for (const requiredEntry of ["NOTICE.md", "docs", "scripts", "src"]) {
  expect((pkg.files ?? []).includes(requiredEntry), `package.json.files 包含 ${requiredEntry}`, "发布清单缺项")
}

const requiredSources = [
  "src/redact.mjs",
  "src/sse.mjs",
  "src/echo-model.mjs",
  "src/http.mjs",
  "src/gate.mjs",
  "src/catalog.mjs",
  "scripts/doctor.mjs",
  "scripts/probe-live.mjs",
  "NOTICE.md",
  "docs/protocol.md",
  "docs/parity.md",
]
for (const relative of requiredSources) {
  expect(existsSync(join(ROOT, relative)), `存在 ${relative}`, "本轮新增文件缺失")
}

const testDirFiles = existsSync(join(ROOT, "tests"))
  ? readdirSync(join(ROOT, "tests")).filter((name) => name.endsWith(".mjs")).map((name) => join(ROOT, "tests", name))
  : []
const syntaxFiles = [...new Set([join(ROOT, "index.mjs"), ...sources, join(ROOT, "scripts", "check.mjs"), ...testDirFiles])].filter((file) => existsSync(file))
const syntaxFailures = syntaxFiles.filter((file) => spawnSync(process.execPath, ["--check", file], { encoding: "utf8" }).status !== 0)
expect(
  syntaxFailures.length === 0,
  `${syntaxFiles.length} 个 mjs 文件 node --check 通过`,
  `语法失败：${syntaxFailures.map((file) => file.split(/[\\/]/).slice(-1)[0]).join("、")}`,
)

try {
  const contextModule = await import(pathToFileURL(join(ROOT, "src", "context.mjs")).href)
  const kindCounts = contextModule.MODELS.reduce((counts, model) => {
    counts[model.kind] = (counts[model.kind] ?? 0) + 1
    return counts
  }, {})
  expect(
    contextModule.MODELS.length === 51 && kindCounts.text === 25 && kindCounts.image === 7 && kindCounts.video === 19,
    `目录 51 模型（文本 ${kindCounts.text} / 图片 ${kindCounts.image} / 视频 ${kindCounts.video}）`,
    "模型数量与 README / doctor 不一致",
  )
} catch (error) {
  expect(false, "context.mjs 可导入", String(error?.message ?? error))
}

const readmeText = readFileSync(join(ROOT, "README.md"), "utf8")
expect(readmeText.includes("51") && readmeText.includes("magpie-design"), "README 写明 51 模型与包名", "README 未同步")
expect(existsSync(join(ROOT, "NOTICE.md")) && readFileSync(join(ROOT, "NOTICE.md"), "utf8").includes("NOTICE"), "NOTICE.md 存在且含标题", "NOTICE")
const probeText = readFileSync(join(ROOT, "scripts", "probe-live.mjs"), "utf8")
expect(probeText.includes("--confirm") && probeText.includes("3426"), "probe-live 默认不发请求并指向 3426", "探测脚本约束缺失")
const doctorText = readFileSync(join(ROOT, "scripts", "doctor.mjs"), "utf8")
expect(!/fetch\s*\(/.test(doctorText) && !doctorText.includes("node:http") && !doctorText.includes("node:https"), "doctor 不联网", "doctor 只做本地自检")
expect(readFileSync(join(ROOT, "src", "redact.mjs"), "utf8").includes("redactText"), "redact.mjs 导出 redactText", "脱敏模块")
expect(readFileSync(join(ROOT, "src", "echo-model.mjs"), "utf8").includes("rewriteSseStream"), "echo-model.mjs 导出 rewriteSseStream", "回显修正")
expect(readFileSync(join(ROOT, "src", "hooks.mjs"), "utf8").includes("X-Magpie-Catalog"), "hooks.mjs 标记目录缓存来源", "目录缓存头")

for (const check of checks) console.log(`${check.ok ? "✓" : "✗"} ${check.label}`)
console.log(`\n通过 ${checks.filter((c) => c.ok).length} · 失败 ${failures.length}`)
if (failures.length) {
  console.log("\n失败明细：")
  for (const failure of failures) console.log(`  - ${failure}`)
  process.exit(1)
}