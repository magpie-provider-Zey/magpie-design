// Model catalog helpers and the dynamic media catalog cache (TTL + single-flight + last-good).

import { MODELS } from "./context.mjs"
import { envNumber } from "./http.mjs"

const GROUP_SUFFIX = /\s*\((?:V2V\/I2V|I2V\/V2V|V2V|I2V|I2I)\)$/i

export const DEFAULT_CATALOG_TTL_MS = 5 * 60_000

function keyCandidatesOf(modelId) {
  const raw = String(modelId ?? "").trim()
  if (!raw) return []
  const strippedImage = raw.replace(/-image$/i, "")
  const strippedGroup = raw.replace(GROUP_SUFFIX, "")
  const strippedBoth = strippedImage.replace(GROUP_SUFFIX, "")
  return [raw, strippedImage, strippedGroup, strippedBoth]
}

function matchesModel(model, candidates) {
  if (candidates.includes(model.id) || candidates.includes(model.name) || candidates.includes(model.apiId)) return true
  return Array.isArray(model.aliases) && model.aliases.some((alias) => candidates.includes(alias))
}

export function apiIdOf(modelId) {
  const raw = String(modelId ?? "").trim()
  if (!raw) return ""
  const found = MODELS.find((model) => matchesModel(model, keyCandidatesOf(raw)))
  if (found) return found.apiId
  if (raw.includes("::")) return apiIdOf(raw.split("::")[0])
  return raw
}

export function catalogModelOf(modelId) {
  const raw = String(modelId ?? "").trim()
  if (!raw) return null
  return MODELS.find((model) => matchesModel(model, keyCandidatesOf(raw))) ?? null
}

/**
 * Normalize any known request key (public id / display name / apiId / legacy alias)
 * to the catalog public id. Unknown values are returned trimmed unchanged.
 */
export function publicModelIdOf(modelId) {
  const raw = String(modelId ?? "").trim()
  if (!raw) return ""
  const found = catalogModelOf(raw)
  if (found) return found.id
  if (raw.includes("::")) return publicModelIdOf(raw.split("::")[0])
  return raw
}

/**
 * Upstream model values that count as an echo of the requested model.
 * Only these are rewritten to the requested id; any other value passes through.
 */
export function equivalentEchoModelSet(requestedModel) {
  const raw = String(requestedModel ?? "").trim()
  const set = new Set()
  if (!raw) return set
  const add = (value) => {
    const text = String(value ?? "").trim().toLowerCase()
    if (text) set.add(text)
  }
  add(raw)
  add(apiIdOf(raw))
  const publicId = publicModelIdOf(raw)
  add(publicId)
  const found = catalogModelOf(publicId)
  if (found) {
    add(found.id)
    add(found.name)
    add(found.apiId)
    for (const alias of found.aliases ?? []) add(alias)
    add(apiIdOf(found.id))
    add(apiIdOf(found.name))
  }
  return set
}

export function isEchoOfRequested(value, requestedModel) {
  if (typeof value !== "string") return false
  return equivalentEchoModelSet(requestedModel).has(value.trim().toLowerCase())
}

export function staticMediaModelOf(modelId, kind = "") {
  const raw = String(modelId ?? "").trim()
  if (!raw) return null
  const wantedKind = kind === "image" || kind === "video" ? kind : ""
  return MODELS.find((model) =>
    model.kind !== "text" &&
    (!wantedKind || model.kind === wantedKind) &&
    (model.apiId === raw || model.id === raw || model.name === raw || (model.aliases ?? []).includes(raw) || apiIdOf(raw) === model.apiId),
  ) ?? null
}

export function createCatalogCache({ ttlMs = envNumber("DDESIGN_CATALOG_TTL_MS", DEFAULT_CATALOG_TTL_MS, { min: 0 }), now = Date.now } = {}) {
  const ttl = Math.max(0, Number(ttlMs) || 0)
  const entries = new Map()
  const inflight = new Map()

  return {
    ttlMs: ttl,

    async get(key, load) {
      const entry = entries.get(key)
      const ageMs = entry ? Math.max(0, now() - entry.fetchedAt) : Infinity
      if (entry && ageMs < ttl) return { value: entry.value, source: "cache", stale: false, ageMs }
      let pending = inflight.get(key)
      if (!pending) {
        pending = Promise.resolve()
          .then(load)
          .then((value) => {
            entries.set(key, { value, fetchedAt: now() })
            return { value, source: "upstream", stale: false, ageMs: 0 }
          })
          .finally(() => {
            if (inflight.get(key) === pending) inflight.delete(key)
          })
        inflight.set(key, pending)
      }
      try {
        return await pending
      } catch (error) {
        const last = entries.get(key)
        if (last) return { value: last.value, source: "last-good", stale: true, ageMs: Math.max(0, now() - last.fetchedAt), error }
        throw error
      }
    },

    invalidate(key) {
      entries.delete(key)
    },

    clear() {
      entries.clear()
    },

    get size() {
      return entries.size
    },

    get pending() {
      return inflight.size
    },
  }
}
