// Unified response correction for chat completions (JSON and SSE).
// Rules:
//  - `model` is always rewritten to the requested public model id on chat
//    completion payloads (alias, display name, apiId, unknown/raw id or a
//    missing field alike), so raw upstream ids never reach the host and
//    request-vs-served stays consistent. Non-chat payloads without a model
//    field (e.g. HTTP 200 business errors) are left untouched.
//  - reasoning is dual-written: reasoning_content <-> reasoning on message/delta/root.
//  - SSE is transformed line-by-line with newline preservation (see sse.mjs).

import { publicModelIdOf } from "./catalog.mjs"
import { transformSseStream } from "./sse.mjs"

function dualWriteReasoning(target) {
  if (!target || typeof target !== "object" || Array.isArray(target)) return false
  const hasReasoningContent = typeof target.reasoning_content === "string" && target.reasoning_content.length > 0
  const hasReasoning = typeof target.reasoning === "string" && target.reasoning.length > 0
  if (hasReasoningContent && !hasReasoning) {
    target.reasoning = target.reasoning_content
    return true
  }
  if (hasReasoning && !hasReasoningContent) {
    target.reasoning_content = target.reasoning
    return true
  }
  return false
}

export function rewriteReasoningShape(json) {
  let changed = false
  if (Array.isArray(json.choices)) {
    for (const choice of json.choices) {
      if (!choice || typeof choice !== "object") continue
      if (dualWriteReasoning(choice.delta)) changed = true
      if (dualWriteReasoning(choice.message)) changed = true
    }
  }
  if (dualWriteReasoning(json)) changed = true
  return changed
}

function isChatCompletionPayload(json) {
  if (Array.isArray(json?.choices)) return true
  return typeof json?.object === "string" && /^chat\.completion(?:\.chunk)?$/i.test(json.object)
}

export function rewriteModelAndReasoning(json, requestedModel) {
  if (!json || typeof json !== "object" || Array.isArray(json)) return false
  let changed = false
  const echoModel = publicModelIdOf(requestedModel)
  if (echoModel && (isChatCompletionPayload(json) || typeof json.model === "string")) {
    if (json.model !== echoModel) {
      json.model = echoModel
      changed = true
    }
  }
  if (rewriteReasoningShape(json)) changed = true
  return changed
}

export function rewriteJsonText(text, requestedModel) {
  if (typeof text !== "string" || !text.trim()) return text
  if (!text.trimStart().startsWith("{")) return text
  let json
  try {
    json = JSON.parse(text)
  } catch {
    return text
  }
  if (!json || typeof json !== "object") return text
  if (!rewriteModelAndReasoning(json, requestedModel)) return text
  return JSON.stringify(json)
}

export function rewriteSsePayload(payloadText, requestedModel) {
  if (typeof payloadText !== "string") return payloadText
  const trimmed = payloadText.trim()
  if (!trimmed || trimmed === "[DONE]" || !trimmed.startsWith("{")) return payloadText
  let json
  try {
    json = JSON.parse(trimmed)
  } catch {
    return payloadText
  }
  if (!json || typeof json !== "object") return payloadText
  if (!rewriteModelAndReasoning(json, requestedModel)) return payloadText
  return JSON.stringify(json)
}

export function rewriteSseStream(body, requestedModel) {
  return transformSseStream(body, (payload) => rewriteSsePayload(payload, requestedModel))
}

/** Rewrite a full Response (SSE or JSON) based on its content-type. Returns the original when untouched. */
export async function rewriteResponse(res, requestedModel, { wantsStream = false } = {}) {
  if (!res?.body) return res
  const contentType = res.headers.get("content-type") ?? ""
  const looksSse = /event-stream/i.test(contentType) || (wantsStream && !/json/i.test(contentType))
  const looksJson = !looksSse && /json/i.test(contentType)
  if (!looksSse && !looksJson) return res
  if (looksSse) {
    const headers = new Headers(res.headers)
    headers.delete("content-length")
    headers.delete("content-encoding")
    return new Response(rewriteSseStream(res.body, requestedModel), { status: res.status, statusText: res.statusText, headers })
  }
  const text = await res.text()
  const next = rewriteJsonText(text, requestedModel)
  const headers = new Headers(res.headers)
  headers.delete("content-length")
  headers.delete("content-encoding")
  return new Response(next, { status: res.status, statusText: res.statusText, headers })
}
