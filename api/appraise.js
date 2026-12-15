// Planar Appraiser server endpoint: Quote -> Settle over Monid.
//
// Quote (phase:"quote") spends $0: it answers instantly from allowlist
// metadata cached from the 2026-12-15 spike (provider, endpoint, inspected
// PER_CALL price) and returns a signed, single-use, 60-second quote token
// bound to item/category/turn. No Monid call is made.
//
// Settle (phase:"settle") is the only phase that can spend, and only after:
//   1. the quote token verifies (HMAC, expiry, single-use),
//   2. a live Monid inspect re-confirms the endpoint is PER_CALL and its
//      inspected price is within the hard cap (<= $0.01/call),
//   3. the run input is built from the server-side allowlist template with
//      the nested pathParams/queryParams/body shape proven in the spike.
// The browser never supplies provider, endpoint, input, signal, or modifier.
//
// Async runs (HTTP 202 + runId, observed for weather/news in the spike) are
// polled with a bounded deadline. Stopping a run is NOT treated as billing
// protection (stop returned 409 while running in the spike), so we never
// claim it prevents a charge. Provider error, timeout, or empty/unusable
// output settles as honest FALLBACK: no modifier, scrying fee refunded in
// game. Actual cost is reported only when Monid reports it; otherwise the
// receipt says cost is pending/unreported rather than inventing $0.
//
// MONID_API_KEY is read from server env only, used as the Bearer credential
// and as HMAC key material for quote tokens, and is never logged or returned.

import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  APPRAISAL_CATEGORIES,
  APPRAISAL_PRICE_CAP_USD,
  computeShift,
  extractSignal,
  quoteForCategory,
} from "../live/src/appraisal.js";

const MONID_BASE = "https://api.monid.ai";
const QUOTE_TTL_MS = 60_000;
const ITEM_IDS = ["potion", "sword", "chest", "slime"];

// Best-effort single-use registry. Serverless instances are ephemeral, so a
// replay across instances inside the 60s window is possible in theory; the
// short expiry, per-item/day client rule, and $0.01 cap bound the damage.
const consumedQuotes = new Set();

const cleanText = (value, max = 80) =>
  String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

function signQuote(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const mac = createHmac("sha256", secret).update(`planar-quote.${body}`).digest("base64url");
  return `${body}.${mac}`;
}

function verifyQuote(token, secret, now) {
  if (typeof token !== "string" || !token.includes(".")) return { ok: false, reason: "malformed-quote" };
  const [body, mac] = token.split(".");
  const expected = createHmac("sha256", secret).update(`planar-quote.${body}`).digest("base64url");
  const a = Buffer.from(mac ?? "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad-quote-signature" };
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed-quote" };
  }
  if (!payload.quoteId || !APPRAISAL_CATEGORIES[payload.category]) return { ok: false, reason: "unknown-quote" };
  if (now > payload.expiresAt) return { ok: false, reason: "quote-expired" };
  if (consumedQuotes.has(payload.quoteId)) return { ok: false, reason: "quote-replayed" };
  return { ok: true, payload };
}

// Price extraction from an inspect response. Live shape verified 2026-12-16:
//   price: { type: "PER_CALL", amount: { value: 0.0003, currency: "USD" } }
// Accept that plus the earlier flat variants, and refuse to run (fallback,
// no spend) when no USD price can be read. Never guess a price.
function numericAmount(value) {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" || typeof value === "string") {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  if (typeof value === "object") {
    if (value.currency && String(value.currency).toUpperCase() !== "USD") return undefined;
    for (const key of ["value", "amount", "usd", "amountUsd", "perCall", "price"]) {
      const n = numericAmount(value[key]);
      if (n !== undefined) return n;
    }
  }
  return undefined;
}

export function parseInspectedPrice(data) {
  const candidates = [
    data?.price, data?.pricing, data?.cost,
    data?.endpoint?.price, data?.result?.price, data?.data?.price,
  ];
  for (const candidate of candidates) {
    if (candidate === null || candidate === undefined) continue;
    const amount = numericAmount(candidate);
    if (amount !== undefined) {
      const model = (typeof candidate === "object" ? findPricingModel(candidate) : null)
        ?? findPricingModel(data);
      return { amountUsd: amount, model };
    }
  }
  return null;
}

function findPricingModel(obj) {
  if (!obj || typeof obj !== "object") return null;
  for (const key of ["pricingModel", "pricing_model", "model", "billingModel", "type"]) {
    const value = obj[key];
    if (typeof value === "string" && /per[_ ]?(call|result)/i.test(value)) {
      return value.toUpperCase().replace(/[\s-]/g, "_");
    }
  }
  return null;
}

// Sync completions carry billing.reportedCost; live shape verified
// 2026-12-16 is { currency:"USD", value:300, unit:"MICRO_DOLLAR" }.
// Async completions carried billedUnits with no billing object. Return
// null (unknown) rather than claiming $0 when nothing is reported.
export function parseReportedCostUsd(data) {
  const reported = data?.billing?.reportedCost ?? data?.result?.billing?.reportedCost;
  if (reported !== null && reported !== undefined && reported !== "") {
    if (typeof reported === "object") {
      if (reported.currency && String(reported.currency).toUpperCase() !== "USD") return null;
      const value = Number(reported.value ?? reported.amount);
      if (Number.isFinite(value)) {
        return /micro/i.test(String(reported.unit ?? "")) ? value / 1_000_000 : value;
      }
    } else if (Number.isFinite(Number(reported))) {
      return Number(reported) / 1_000_000;
    }
  }
  const direct = data?.billing?.costUsd ?? data?.actualCostUsd;
  if (Number.isFinite(Number(direct)) && direct !== null && direct !== undefined && direct !== "") {
    return Number(direct);
  }
  return null;
}

function runOutput(data) {
  return data?.output ?? data?.result?.output ?? data?.data?.output ?? data?.result ?? data?.data ?? null;
}

function runStatus(data) {
  const raw = String(data?.status ?? data?.state ?? data?.result?.status ?? "").toLowerCase();
  if (["completed", "complete", "succeeded", "success", "done", "finished"].includes(raw)) return "completed";
  if (["failed", "error", "errored", "cancelled", "canceled"].includes(raw)) return "failed";
  if (["running", "pending", "queued", "processing", "in_progress"].includes(raw)) return "running";
  return raw ? "unknown" : "completed"; // sync 200 with output and no status field
}

export function createAppraiser({
  apiKey = process.env.MONID_API_KEY,
  fetchImpl = fetch,
  now = () => Date.now(),
  settleDeadlineMs = 14_000,
  pollIntervalMs = 800,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  async function monidCall(method, path, body, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${MONID_BASE}${path}`, {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          accept: "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        redirect: "manual",
      });
      let data = null;
      try { data = await response.json(); } catch { /* non-JSON upstream body */ }
      return { status: response.status, data };
    } finally {
      clearTimeout(timer);
    }
  }

  function quote({ category, itemId, turnId }) {
    const categoryId = cleanText(category, 32);
    const item = ITEM_IDS.includes(itemId) ? itemId : null;
    const base = quoteForCategory(categoryId, item);
    if (!base || !item) return { status: 400, body: { error: "Unknown appraisal category or item" } };
    const issuedAt = now();
    const payload = {
      quoteId: `qt_${randomUUID()}`,
      category: categoryId,
      itemId: item,
      turnId: cleanText(turnId, 80),
      quotedCostUsd: base.quotedCostUsd,
      scryingFeeCoins: base.scryingFeeCoins,
      issuedAt,
      expiresAt: issuedAt + QUOTE_TTL_MS,
    };
    // Without a server key we can still show the cached quote; settle will
    // fall back honestly. Sign with a placeholder so the shape is stable —
    // settle rejects it because no key is configured.
    const token = signQuote(payload, apiKey || "unconfigured");
    return {
      status: 200,
      body: {
        phase: "QUOTE",
        quote: { ...base, quoteId: payload.quoteId, expiresAt: payload.expiresAt, ttlSeconds: QUOTE_TTL_MS / 1000 },
        quoteToken: token,
        spendUsd: 0,
      },
    };
  }

  function fallbackReceipt(payload, category, reason, extra = {}) {
    return {
      phase: "SETTLED",
      receipt: {
        quoteId: payload?.quoteId ?? null,
        status: "FALLBACK",
        fallbackReason: reason,
        category: category?.id ?? payload?.category ?? null,
        provider: category?.provider ?? null,
        endpoint: category?.endpoint ?? null,
        quotedCostUsd: payload?.quotedCostUsd ?? category?.quotedCostUsd ?? null,
        actualCostUsd: extra.actualCostUsd ?? null,
        costNote: extra.actualCostUsd === null || extra.actualCostUsd === undefined
          ? "actual cost not reported by provider"
          : "actual cost reported by provider",
        latencyMs: extra.latencyMs ?? null,
        scryingFeeCoins: payload?.scryingFeeCoins ?? null,
        feeRefunded: true,
        signal: 0,
        shift: 0,
        summary: "Planar static. The scrying fee is refunded and the price is unchanged.",
      },
    };
  }

  async function settle({ quoteToken }) {
    const startedAt = now();
    if (!apiKey) {
      return { status: 200, body: fallbackReceipt(null, null, "monid-key-not-configured") };
    }
    const checked = verifyQuote(quoteToken, apiKey, now());
    if (!checked.ok) {
      return { status: 200, body: fallbackReceipt(null, null, checked.reason) };
    }
    const payload = checked.payload;
    const category = APPRAISAL_CATEGORIES[payload.category];
    consumedQuotes.add(payload.quoteId); // single-use, consumed before spend

    if (!category.enabled) {
      return { status: 200, body: fallbackReceipt(payload, category, "category-disabled") };
    }
    if (payload.quotedCostUsd > APPRAISAL_PRICE_CAP_USD) {
      return { status: 200, body: fallbackReceipt(payload, category, "quote-above-cap") };
    }

    const deadline = startedAt + settleDeadlineMs;
    const remaining = () => Math.max(0, deadline - now());

    // Live inspect: re-verify PER_CALL price against the cap before running.
    let inspected;
    try {
      inspected = await monidCall("POST", "/v1/inspect",
        { provider: category.provider, endpoint: category.endpoint },
        Math.min(6_000, remaining()));
    } catch {
      return { status: 200, body: fallbackReceipt(payload, category, "inspect-timeout", { latencyMs: now() - startedAt }) };
    }
    if (inspected.status !== 200) {
      return { status: 200, body: fallbackReceipt(payload, category, `inspect-http-${inspected.status}`, { latencyMs: now() - startedAt }) };
    }
    const price = parseInspectedPrice(inspected.data);
    if (!price) {
      // Log shape keys only (never values that could carry secrets) so a
      // parser miss is debuggable from server logs after the morning deploy.
      console.warn("appraise: unparsable inspect price shape", Object.keys(inspected.data ?? {}));
      return { status: 200, body: fallbackReceipt(payload, category, "inspect-price-unreadable", { latencyMs: now() - startedAt }) };
    }
    if (price.model && price.model !== "PER_CALL") {
      return { status: 200, body: fallbackReceipt(payload, category, "not-per-call", { latencyMs: now() - startedAt }) };
    }
    if (price.amountUsd > APPRAISAL_PRICE_CAP_USD) {
      return { status: 200, body: fallbackReceipt(payload, category, "inspected-price-above-cap", { latencyMs: now() - startedAt }) };
    }

    const input = category.buildInput();
    let run;
    try {
      run = await monidCall("POST", "/v1/run",
        { provider: category.provider, endpoint: category.endpoint, input },
        Math.min(12_000, remaining()));
    } catch {
      // A client timeout does not prove no billing (spike: Amazon billed
      // after a 25s timeout). Say so; refund only the in-game fee.
      return { status: 200, body: fallbackReceipt(payload, category, "run-timeout-billing-unknown", { latencyMs: now() - startedAt }) };
    }

    // Async path: HTTP 202 + runId, poll inside the bounded deadline.
    if (run.status === 202) {
      const runId = run.data?.runId ?? run.data?.id ?? run.data?.result?.runId;
      if (!runId) {
        return { status: 200, body: fallbackReceipt(payload, category, "async-without-run-id", { latencyMs: now() - startedAt }) };
      }
      let polled = null;
      while (remaining() > 0) {
        await sleep(Math.min(pollIntervalMs, remaining()));
        try {
          polled = await monidCall("GET", `/v1/runs/${encodeURIComponent(runId)}`, undefined,
            Math.min(6_000, remaining()));
        } catch {
          polled = null;
          continue;
        }
        if (polled.status === 200 && runStatus(polled.data) !== "running") break;
        polled = null;
      }
      if (!polled) {
        return { status: 200, body: fallbackReceipt(payload, category, "async-poll-timeout-billing-unknown", { latencyMs: now() - startedAt }) };
      }
      run = polled;
    }

    const latencyMs = now() - startedAt;
    const actualCostUsd = parseReportedCostUsd(run.data);
    if (run.status !== 200 || runStatus(run.data) === "failed") {
      return { status: 200, body: fallbackReceipt(payload, category, `provider-http-${run.status}`, { latencyMs, actualCostUsd }) };
    }

    const extracted = extractSignal(category.id, runOutput(run.data));
    if (!extracted) {
      return { status: 200, body: fallbackReceipt(payload, category, "empty-or-unusable-output", { latencyMs, actualCostUsd }) };
    }

    const { signal, attunement, shift } = computeShift(extracted.signal, payload.itemId);
    return {
      status: 200,
      body: {
        phase: "SETTLED",
        receipt: {
          quoteId: payload.quoteId,
          status: "VERIFIED",
          category: category.id,
          itemId: payload.itemId,
          provider: category.provider,
          endpoint: category.endpoint,
          pricingModel: "PER_CALL",
          quotedCostUsd: payload.quotedCostUsd,
          inspectedCostUsd: price.amountUsd,
          actualCostUsd,
          costNote: actualCostUsd === null
            ? "actual cost pending: provider did not report it (async runs may not)"
            : "actual cost reported by provider",
          latencyMs,
          scryingFeeCoins: payload.scryingFeeCoins,
          feeRefunded: false,
          signal,
          attunement,
          shift,
          summary: extracted.summary,
          metric: extracted.metric,
        },
      },
    };
  }

  return { quote, settle };
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16_384) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export default async function handler(req, res) {
  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.setHeader("cache-control", "no-store");
    res.end(JSON.stringify(body));
  };
  if (req.method !== "POST") return send(405, { error: "Method not allowed" });
  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    return send(400, { error: "Invalid JSON body" });
  }
  const appraiser = createAppraiser();
  try {
    if (body.phase === "quote") {
      const { status, body: out } = appraiser.quote(body);
      return send(status, out);
    }
    if (body.phase === "settle") {
      const { status, body: out } = await appraiser.settle(body);
      return send(status, out);
    }
    return send(400, { error: "phase must be quote or settle" });
  } catch {
    return send(500, { error: "Appraisal failed safely; no modifier applied" });
  }
}
