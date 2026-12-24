import test from "node:test"
import assert from "node:assert/strict"
import { sanitizeTools } from "../src/tool-schema.mjs"

test("工具 schema 清洗：内联 $defs/$ref、去 draft 关键字、可空 type 数组取非 null 类型", () => {
  const original = [{
    type: "function",
    function: {
      name: "mcp__craft__core_evidence_show",
      description: "All evidence recorded in this session",
      parameters: {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        $defs: { Detail: { enum: ["complete", "summary"], type: "string" } },
        title: "BundleParams",
        additionalProperties: false,
        type: "object",
        properties: {
          detail: { $ref: "#/$defs/Detail", default: "summary" },
          evidence_id: { default: null, description: "Only this record.", type: ["string", "null"] },
          operation: { anyOf: [{ type: "string" }, { type: "null" }], description: "Only this operation." },
          limit: { type: ["integer", "null"], default: 20, format: "uint32", minimum: 1 },
          format: { type: "string", format: "date-time", default: "x" },
        },
        required: ["detail"],
      },
    },
  }]
  const before = JSON.stringify(original)
  const [tool] = sanitizeTools(original)
  assert.deepEqual(tool, {
    type: "function",
    function: {
      name: "mcp__craft__core_evidence_show",
      description: "All evidence recorded in this session",
      parameters: {
        additionalProperties: false,
        type: "object",
        properties: {
          detail: { enum: ["complete", "summary"], type: "string" },
          evidence_id: { description: "Only this record.", type: "string" },
          operation: { description: "Only this operation.", type: "string" },
          limit: { type: "integer", minimum: 1 },
          format: { type: "string" },
        },
        required: ["detail"],
      },
    },
  })
  assert.equal(JSON.stringify(original), before, "不修改调用方原始 tools")
})

test("工具 schema 清洗：多分支 anyOf/oneOf 保留且递归清洗，allOf 合并，additionalProperties/items 对象递归处理", () => {
  const [tool] = sanitizeTools([{
    type: "function",
    function: {
      name: "mixed",
      parameters: {
        type: "object",
        properties: {
          value: {
            description: "string or number",
            oneOf: [{ type: ["integer", "null"], default: 0 }, { type: ["string", "null"], maxLength: 8 }],
          },
          composite: { allOf: [{ type: "object", properties: { a: { type: ["string", "null"], default: null } } }, { properties: { b: { enum: ["x"], type: "string", default: "x" } } }] },
          map: { type: "object", additionalProperties: { anyOf: [{ type: "string" }, { type: "null" }], default: null } },
          list: { type: "array", items: [{ type: ["string", "null"] }, { type: ["integer", "null"] }] },
        },
        not: { required: ["forbidden"] },
      },
    },
  }])
  assert.deepEqual(tool.function.parameters, {
    type: "object",
    properties: {
      value: { description: "string or number", oneOf: [{ type: "integer" }, { type: "string", maxLength: 8 }] },
      composite: { type: "object", properties: { a: { type: "string" }, b: { enum: ["x"], type: "string" } } },
      map: { type: "object", additionalProperties: { type: "string" } },
      list: { type: "array", items: [{ type: "string" }, { type: "integer" }] },
    },
  })
})

test("工具 schema 清洗：无 parameters/非数组/非 function 条目原样保留", () => {
  const input = [{ type: "function", function: { name: "no_args" } }, { type: "custom", custom: { x: 1 } }]
  const out = sanitizeTools(input)
  assert.deepEqual(out, input)
  assert.equal(sanitizeTools(undefined), undefined)
  const output = out[0]
  assert.equal(output, input[0])
})

test("工具 schema 清洗：循环 $ref 不炸，超深截断为空对象；无法解析的 $ref 原样保留", () => {
  const cyclic = {
    type: "object",
    $defs: { Loop: { type: "object", properties: { self: { $ref: "#/$defs/Loop" } } } },
    properties: { node: { $ref: "#/$defs/Loop" } },
  }
  const [tool] = sanitizeTools([{ type: "function", function: { name: "loop", parameters: cyclic } }])
  assert.equal(tool.function.parameters.type, "object")
  assert.equal(tool.function.parameters.$defs, undefined)

  const external = { type: "object", properties: { v: { $ref: "https://example.com/schema.json#/A" } } }
  const [kept] = sanitizeTools([{ type: "function", function: { name: "ext", parameters: external } }])
  assert.deepEqual(kept.function.parameters.properties.v, { $ref: "https://example.com/schema.json#/A" })
})

test("loader 聊天请求：发上游前降级 tools 的 draft 2020-12 schema，保留 tool_choice，不改调用方对象", async () => {
  const { loaderHook } = await import("../src/hooks.mjs")
  const auth = { access: "a=1", metadata: { cookie: "a=1", csrf: "c=2" } }
  const sent = []
  const original = {
    model: "gpt-6.1-sol",
    stream: false,
    messages: [{ role: "user", content: "hi" }],
    tools: [{
      type: "function",
      function: {
        name: "evidence_show",
        description: "show evidence",
        parameters: {
          $schema: "https://json-schema.org/draft/2020-12/schema",
          $defs: { Detail: { enum: ["complete", "summary"], type: "string" } },
          type: "object",
          properties: {
            detail: { $ref: "#/$defs/Detail", default: "summary" },
            limit: { type: ["integer", "null"], default: 20 },
          },
          required: ["detail"],
        },
      },
    }],
    tool_choice: { type: "function", function: { name: "evidence_show" } },
  }
  const before = JSON.stringify(original.tools)
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    sent.push(JSON.parse(String(init.body)))
    return new Response(JSON.stringify({ model: "gpt-6.1-sol", choices: [{ message: { role: "assistant", content: "ok" } }] }), { status: 200, headers: { "content-type": "application/json" } })
  }
  try {
    const loader = await loaderHook()(async () => auth)
    const response = await loader.fetch("https://d.design/api/agent/v1/chat/completions", { method: "POST", body: JSON.stringify(original) })
    assert.equal(response.status, 200)
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(sent.length, 1)
  const params = sent[0].tools[0].function.parameters
  assert.equal(params.$schema, undefined, "去 $schema")
  assert.equal(params.$defs, undefined, "去 $defs")
  assert.deepEqual(params.properties.detail, { enum: ["complete", "summary"], type: "string" }, "内联 $ref 并去 default")
  assert.deepEqual(params.properties.limit, { type: "integer" }, "可空 type 取非 null")
  assert.deepEqual(params.required, ["detail"])
  assert.deepEqual(sent[0].tool_choice, original.tool_choice, "tool_choice 原样")
  assert.equal(sent[0].messages.length, 1)
  assert.equal(JSON.stringify(original.tools), before, "调用方原始 tools 不被修改")
})
