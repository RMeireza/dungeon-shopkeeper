import test from "node:test";
import assert from "node:assert/strict";
import { createAppraiser, parseInspectedPrice, parseReportedCostUsd } from "../../api/appraise.js";
import {
  APPRAISAL_PRICE_CAP_USD,
  applyShiftToPrice,
  computeShift,
  extractSignal,
  quoteForCategory,
  scryingFeeCoins,
} from "../src/appraisal.js";

const KEY = "test-only-key-never-real";
const jsonResponse = (status, data) => ({ status, json: async () => data });

// Mock Monid: inspect + run (+ optional async poll), records every call.
function mockMonid({ inspectPrice = 0.0003, inspectModel = "PER_CALL", runStatus = 200, runData, pollData } = {}) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ url, method: options.method, body, auth: options.headers?.authorization });
    if (url.endsWith("/v1/inspect")) {
      // Real live inspect shape (verified 2026-12-16).
      return jsonResponse(200, { price: { type: inspectModel, amount: { value: inspectPrice, currency: "USD" } } });
    }
    if (url.endsWith("/v1/run")) return jsonResponse(runStatus, runData);
    if (url.includes("/v1/runs/")) return jsonResponse(200, pollData);
    throw new Error(`unexpected mock url ${url}`);
  };
  return { calls, fetchImpl };
}

const ethOutput = (price) => ({ coins: { "coingecko:ethereum": { price, symbol: "ETH" } } });

async function quoteAndSettle(appraiser, category = "crypto", itemId = "sword") {
  const quoted = appraiser.quote({ category, itemId, turnId: "turn-1" });
  assert.equal(quoted.status, 200);
  const settled = await appraiser.settle({ quoteToken: quoted.body.quoteToken });
  return { quoted, settled };
}

test("quote is instant from cache, spends $0, and shows fee/provider/cost", () => {
  const { calls, fetchImpl } = mockMonid();
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { status, body } = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "turn-1" });
  assert.equal(status, 200);
  assert.equal(body.spendUsd, 0);
  assert.equal(calls.length, 0, "quote must not call Monid");
  assert.equal(body.quote.provider, "defillama");
  assert.equal(body.quote.quotedCostUsd, 0.0003);
  assert.equal(body.quote.scryingFeeCoins, 1);
  assert.equal(body.quote.priceCapUsd, APPRAISAL_PRICE_CAP_USD);
  assert.ok(!JSON.stringify(body).includes(KEY), "key never in quote response");
});

test("allowlist-only routing: unknown category/item rejected, browser cannot pick provider", async () => {
  const { calls, fetchImpl } = mockMonid({ runData: { output: ethOutput(3300), billing: { reportedCost: { currency: "USD", value: 300, unit: "MICRO_DOLLAR" } } } });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  assert.equal(appraiser.quote({ category: "ecommerce", itemId: "sword" }).status, 400);
  assert.equal(appraiser.quote({ category: "crypto", itemId: "dragon" }).status, 400);
  // Even if the browser smuggles provider/endpoint/modifier fields, settle
  // ignores them and runs only the allowlisted route from the signed quote.
  const quoted = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "t", provider: "evil", endpoint: "/x" });
  const settled = await appraiser.settle({ quoteToken: quoted.body.quoteToken, provider: "evil", shift: 0.99 });
  const runCall = calls.find((c) => c.url.endsWith("/v1/run"));
  assert.equal(runCall.body.provider, "defillama");
  assert.equal(runCall.body.endpoint, "/coins/prices/current/{coins}");
  assert.deepEqual(runCall.body.input, { pathParams: { coins: "coingecko:ethereum" } });
  assert.ok(Math.abs(settled.body.receipt.shift) <= 0.15);
});

test("inspected price above cap blocks the run entirely (no spend)", async () => {
  const { calls, fetchImpl } = mockMonid({ inspectPrice: 0.05, runData: { output: ethOutput(3300) } });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { settled } = await quoteAndSettle(appraiser);
  assert.equal(settled.body.receipt.status, "FALLBACK");
  assert.equal(settled.body.receipt.fallbackReason, "inspected-price-above-cap");
  assert.equal(settled.body.receipt.feeRefunded, true);
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/run")).length, 0, "run must not be called above cap");
});

test("non-PER_CALL inspected pricing is rejected before run", async () => {
  const { calls, fetchImpl } = mockMonid({ inspectPrice: 0.001, inspectModel: "PER_RESULT", runData: {} });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { settled } = await quoteAndSettle(appraiser);
  assert.equal(settled.body.receipt.fallbackReason, "not-per-call");
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/run")).length, 0);
});

test("verified settle: receipt shows provider, reported cost, bounded shift", async () => {
  const { fetchImpl } = mockMonid({ runData: { output: ethOutput(3750), billing: { reportedCost: { currency: "USD", value: 300, unit: "MICRO_DOLLAR" } } } });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { settled } = await quoteAndSettle(appraiser);
  const r = settled.body.receipt;
  assert.equal(r.status, "VERIFIED");
  assert.equal(r.provider, "defillama");
  assert.equal(r.actualCostUsd, 0.0003);
  assert.equal(r.feeRefunded, false);
  assert.equal(r.signal, 1); // 3750 is +25% over the 3000 reference
  assert.equal(r.shift, 0.12); // alpha 0.12, sword attunement 1.0
  assert.match(r.summary, /Ethereum \$3,750/);
  assert.ok(!JSON.stringify(settled.body).includes(KEY));
});

test("shift is hard-clamped to +/-15% even at max signal and attunement", () => {
  assert.equal(computeShift(1, "chest").shift, 0.15);
  assert.equal(computeShift(-1, "chest").shift, -0.15);
  assert.equal(computeShift(99, "chest").signal, 1);
  assert.equal(computeShift(-99, "sword").shift, -0.12);
  // Price application respects floor and 115%-of-list ceiling.
  assert.equal(applyShiftToPrice({ currentPrice: 95, listPrice: 95, floorPrice: 57, shift: 0.15 }), 109);
  assert.equal(applyShiftToPrice({ currentPrice: 60, listPrice: 95, floorPrice: 57, shift: -0.15 }), 57);
  assert.equal(applyShiftToPrice({ currentPrice: 95, listPrice: 95, floorPrice: 57, shift: 5 }), 109);
});

test("delete-it: a settled appraisal changes the haggle purse outcome", () => {
  // Sword at list 95. A cold signal (S=-1) appraises it to 84 before any
  // offer, so the same Fair-offer path costs fewer coins than haggling blind.
  const { shift } = computeShift(-1, "sword");
  const appraised = applyShiftToPrice({ currentPrice: 95, listPrice: 95, floorPrice: 57, shift });
  assert.equal(appraised, 84);
  assert.ok(appraised < 95, "appraisal must move the price or it is cosmetic");
});

test("empty output falls back with fee refund and no modifier", async () => {
  const { fetchImpl } = mockMonid({ runData: { output: { coins: {} }, billing: { reportedCost: { currency: "USD", value: 300, unit: "MICRO_DOLLAR" } } } });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { settled } = await quoteAndSettle(appraiser);
  const r = settled.body.receipt;
  assert.equal(r.status, "FALLBACK");
  assert.equal(r.fallbackReason, "empty-or-unusable-output");
  assert.equal(r.feeRefunded, true);
  assert.equal(r.shift, 0);
  assert.equal(r.actualCostUsd, 0.0003, "empty output can still bill; report it honestly");
});

test("provider error falls back, fee refunded, cost not invented", async () => {
  const { fetchImpl } = mockMonid({ runStatus: 502, runData: { output: null } });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const { settled } = await quoteAndSettle(appraiser, "news");
  const r = settled.body.receipt;
  assert.equal(r.status, "FALLBACK");
  assert.equal(r.feeRefunded, true);
  assert.equal(r.actualCostUsd, null);
  assert.match(r.costNote, /not reported/);
});

test("async 202 settle polls to completion and reports cost as pending", async () => {
  const headlines = { articles: [{ sentiment: "Positive" }, { sentiment: "Positive" }, { sentiment: "Negative" }] };
  const { calls, fetchImpl } = mockMonid({
    inspectPrice: 0.01,
    runStatus: 202,
    runData: { runId: "run_123", status: "running" },
    pollData: { status: "completed", output: headlines, billedUnits: 1 },
  });
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl, sleep: async () => {} });
  const { settled } = await quoteAndSettle(appraiser, "news");
  const r = settled.body.receipt;
  assert.equal(r.status, "VERIFIED");
  assert.ok(calls.some((c) => c.url.includes("/v1/runs/run_123")), "must poll the async run");
  assert.equal(r.actualCostUsd, null, "async completion had no billing object in spike");
  assert.match(r.costNote, /pending/);
  assert.ok(r.signal > 0);
  const runCall = calls.find((c) => c.url.endsWith("/v1/run"));
  assert.deepEqual(runCall.body.input, { queryParams: { ticker: "AAPL" } });
});

test("async poll timeout falls back without claiming stop prevents billing", async () => {
  const { fetchImpl } = mockMonid({
    inspectPrice: 0.01,
    runStatus: 202,
    runData: { runId: "run_slow", status: "running" },
    pollData: { status: "running" },
  });
  let clock = 0;
  const appraiser = createAppraiser({
    apiKey: KEY, fetchImpl,
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    settleDeadlineMs: 2_000, pollIntervalMs: 500,
  });
  const { settled } = await quoteAndSettle(appraiser, "news");
  assert.equal(settled.body.receipt.status, "FALLBACK");
  assert.equal(settled.body.receipt.fallbackReason, "async-poll-timeout-billing-unknown");
  assert.equal(settled.body.receipt.feeRefunded, true);
});

test("quote is single-use and expires; replay/expired settle spends nothing", async () => {
  const { calls, fetchImpl } = mockMonid({ runData: { output: ethOutput(3300), billing: { reportedCost: { currency: "USD", value: 300, unit: "MICRO_DOLLAR" } } } });
  let clock = 1_000_000;
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl, now: () => clock });
  const quoted = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "t" });
  const first = await appraiser.settle({ quoteToken: quoted.body.quoteToken });
  assert.equal(first.body.receipt.status, "VERIFIED");
  const runsAfterFirst = calls.filter((c) => c.url.endsWith("/v1/run")).length;
  const replay = await appraiser.settle({ quoteToken: quoted.body.quoteToken });
  assert.equal(replay.body.receipt.fallbackReason, "quote-replayed");
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/run")).length, runsAfterFirst);

  const stale = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "t" });
  clock += 61_000;
  const expired = await appraiser.settle({ quoteToken: stale.body.quoteToken });
  assert.equal(expired.body.receipt.fallbackReason, "quote-expired");
  assert.equal(calls.filter((c) => c.url.endsWith("/v1/run")).length, runsAfterFirst);
});

test("tampered quote token is rejected before any Monid call", async () => {
  const { calls, fetchImpl } = mockMonid();
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const quoted = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "t" });
  const forged = `${Buffer.from(JSON.stringify({ quoteId: "qt_x", category: "news", itemId: "sword", quotedCostUsd: 0, scryingFeeCoins: 0, expiresAt: Date.now() + 60000 })).toString("base64url")}.AAAA`;
  const settled = await appraiser.settle({ quoteToken: forged });
  assert.equal(settled.body.receipt.fallbackReason, "bad-quote-signature");
  assert.equal(calls.length, 0);
  assert.ok(quoted.body.quoteToken.includes("."));
});

test("missing server key settles as honest fallback, never verified", async () => {
  const { calls, fetchImpl } = mockMonid();
  const appraiser = createAppraiser({ apiKey: undefined, fetchImpl });
  const quoted = appraiser.quote({ category: "crypto", itemId: "sword", turnId: "t" });
  const settled = await appraiser.settle({ quoteToken: quoted.body.quoteToken });
  assert.equal(settled.body.receipt.status, "FALLBACK");
  assert.equal(settled.body.receipt.fallbackReason, "monid-key-not-configured");
  assert.equal(calls.length, 0);
});

test("weather category is disabled-with-fallback (slugs not guessed)", async () => {
  const { calls, fetchImpl } = mockMonid();
  const appraiser = createAppraiser({ apiKey: KEY, fetchImpl });
  const quoted = appraiser.quote({ category: "weather", itemId: "sword", turnId: "t" });
  assert.equal(quoted.body.quote.enabled, false);
  const settled = await appraiser.settle({ quoteToken: quoted.body.quoteToken });
  assert.equal(settled.body.receipt.status, "FALLBACK");
  assert.equal(settled.body.receipt.fallbackReason, "category-disabled");
  assert.equal(calls.length, 0, "disabled category must not call Monid");
});

test("search signal counts live results; fee mapping is deterministic", () => {
  const extracted = extractSignal("search", { results: Array.from({ length: 10 }, (_, i) => ({ title: `r${i}` })) });
  assert.equal(extracted.signal, 1);
  assert.equal(extractSignal("search", { results: [] }), null);
  assert.equal(extractSignal("crypto", { coins: {} }), null);
  assert.equal(scryingFeeCoins(0.0003), 1);
  assert.equal(scryingFeeCoins(0.004), 2);
  assert.equal(scryingFeeCoins(0.01), 5);
  assert.equal(quoteForCategory("news", "sword").scryingFeeCoins, 5);
});

test("inspect/cost parsers handle spike shapes and refuse unknowns", () => {
  assert.deepEqual(parseInspectedPrice({ price: { type: "PER_CALL", amount: { value: 0.0003, currency: "USD" } } }), { amountUsd: 0.0003, model: "PER_CALL" });
  assert.deepEqual(parseInspectedPrice({ price: { amount: 0.01, model: "PER_CALL" } }), { amountUsd: 0.01, model: "PER_CALL" });
  assert.equal(parseInspectedPrice({ price: { type: "PER_CALL", amount: { value: 5, currency: "EUR" } } }), null);
  assert.deepEqual(parseInspectedPrice({ price: 0.004 }), { amountUsd: 0.004, model: null });
  assert.equal(parseInspectedPrice({ something: "else" }), null);
  assert.equal(parseReportedCostUsd({ billing: { reportedCost: { currency: "USD", value: 4000, unit: "MICRO_DOLLAR" } } }), 0.004);
  assert.equal(parseReportedCostUsd({ billing: { reportedCost: 4000 } }), 0.004);
  assert.equal(parseReportedCostUsd({ billedUnits: 1 }), null);
});
