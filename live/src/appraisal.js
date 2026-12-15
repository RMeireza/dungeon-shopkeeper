// Planar Appraiser — deterministic appraisal rules shared by browser and server.
//
// Authority split (same pattern as the live haggle screen): Monid supplies one
// verified external signal; everything economic is computed here, in plain
// deterministic code. Neither the model nor a provider payload can set a
// price, purse, stock, or patience value directly. The only effect a settled
// appraisal can have is a price shift hard-clamped to +/-15%, never below the
// defended margin floor and never above 115% of list.
//
// Allowlist metadata below is cached from the 2026-12-15 Monid spike
// (MONID-SPIKE-2026-12-15.md): provider, endpoint, inspected PER_CALL price,
// and the nested input location that actually worked. Quote uses this cache
// so quoting spends $0 and is instant; settle re-inspects live and enforces
// the price cap again before any run call.

export const APPRAISAL_PRICE_CAP_USD = 0.01; // hard cap per appraisal run
export const MAX_SHIFT = 0.15; // appraisal can move a price at most +/-15%
export const BASE_ALPHA = 0.12; // signal -> shift scale before attunement

// Attunement by item: how strongly planar signals resonate with each relic.
export const ATTUNEMENT = { chest: 1.25, sword: 1.0, potion: 0.5, slime: 0.5 };

export const APPRAISAL_CATEGORIES = {
  crypto: {
    id: "crypto",
    label: "Crypto omen",
    rumor: "Ethereum's planar price",
    provider: "defillama",
    endpoint: "/coins/prices/current/{coins}",
    quotedCostUsd: 0.0003,
    pricingModel: "PER_CALL",
    enabled: true,
    // Nested exactly as proven in the spike (flat input returned empty coins).
    buildInput: () => ({ pathParams: { coins: "coingecko:ethereum" } }),
  },
  search: {
    id: "search",
    label: "Rumor search",
    rumor: "Live web demand for dungeon relics",
    provider: "keenable",
    endpoint: "/v1/search",
    quotedCostUsd: 0.004,
    pricingModel: "PER_CALL",
    enabled: true,
    buildInput: () => ({ body: { query: "dungeon relic market demand", mode: "realtime" } }),
  },
  news: {
    id: "news",
    label: "News sentiment",
    rumor: "Market headline sentiment (AAPL)",
    provider: "finviz",
    endpoint: "/get_stock_news_sentiment",
    quotedCostUsd: 0.01,
    pricingModel: "PER_CALL",
    enabled: true,
    buildInput: () => ({ queryParams: { ticker: "AAPL" } }),
  },
  weather: {
    id: "weather",
    label: "Weather / air",
    rumor: "Tokyo weather and air quality",
    provider: "iqair",
    endpoint: "/get_city_air_quality",
    quotedCostUsd: 0.01,
    pricingModel: "PER_CALL",
    // Disabled in v1: the spike proved the endpoint and that it needs
    // city/state/country queryParams slugs, but did not record the exact
    // slug values that worked. We do not guess provider inputs, so this
    // category settles as honest fallback until the slugs are re-verified.
    enabled: false,
    disabledReason: "exact IQAir city/state/country slugs not recorded in spike; not guessing",
    buildInput: () => null,
  },
};

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Scrying fee in coins, derived deterministically from the quoted USD cost
// and shown on the quote card before the player commits. $0.0003 -> 1 coin,
// $0.004 -> 2 coins, $0.01 -> 5 coins.
export function scryingFeeCoins(quotedCostUsd) {
  if (!Number.isFinite(quotedCostUsd) || quotedCostUsd < 0) return 1;
  return clamp(Math.ceil(quotedCostUsd * 500), 1, 10);
}

// Normalized signal S in [-1, 1] plus attunement -> clamped price shift.
export function computeShift(signal, itemId) {
  const s = clamp(Number.isFinite(signal) ? signal : 0, -1, 1);
  const attunement = ATTUNEMENT[itemId] ?? 1.0;
  const shift = clamp(s * attunement * BASE_ALPHA, -MAX_SHIFT, MAX_SHIFT);
  return { signal: s, attunement, shift };
}

// Apply a settled shift to a price. Deterministic bounds: never below the
// margin floor, never above 115% of list, always a whole coin >= 1.
export function applyShiftToPrice({ currentPrice, listPrice, floorPrice, shift }) {
  const bounded = clamp(Number.isFinite(shift) ? shift : 0, -MAX_SHIFT, MAX_SHIFT);
  const raw = Math.round(currentPrice * (1 + bounded));
  const ceiling = Math.ceil(listPrice * (1 + MAX_SHIFT));
  return clamp(raw, Math.max(1, floorPrice), Math.max(ceiling, floorPrice));
}

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Depth-limited walk collecting numbers stored under a key matching `keyRe`.
function collectNumbersByKey(value, keyRe, depth = 0, out = []) {
  if (depth > 6 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    for (const entry of value) collectNumbersByKey(entry, keyRe, depth + 1, out);
    return out;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (keyRe.test(key) && Number.isFinite(Number(entry)) && entry !== "" && entry !== null) {
      out.push(Number(entry));
    } else if (entry !== null && typeof entry === "object") {
      collectNumbersByKey(entry, keyRe, depth + 1, out);
    }
  }
  return out;
}

function largestArrayLength(value, depth = 0) {
  if (depth > 6 || value === null || typeof value !== "object") return 0;
  if (Array.isArray(value)) {
    return Math.max(value.length, ...value.map((v) => largestArrayLength(v, depth + 1)), 0);
  }
  return Math.max(0, ...Object.values(value).map((v) => largestArrayLength(v, depth + 1)));
}

function countSentimentLabels(value) {
  const text = JSON.stringify(value ?? "");
  const count = (re) => (text.match(re) || []).length;
  return {
    positive: count(/"positive"/gi),
    negative: count(/"negative"/gi),
    neutral: count(/"neutral"/gi),
  };
}

// Game-side reference for the crypto omen. This is a disclosed in-game
// attunement reference, not a claim about market movement: the receipt shows
// the observed price next to this reference so the mapping is auditable.
export const CRYPTO_REFERENCE_USD = 3000;

// Extract one bounded signal from a provider payload. Returns null when the
// payload carries no usable metric (empty/error output -> fallback, refund).
export function extractSignal(categoryId, output) {
  if (output === null || output === undefined) return null;
  if (isPlainObject(output) && Object.keys(output).length === 0) return null;

  if (categoryId === "crypto") {
    const prices = collectNumbersByKey(output, /^price$/i).filter((n) => n > 0);
    if (!prices.length) return null; // e.g. spike's empty coins:{} case
    const price = prices[0];
    const signal = clamp((price / CRYPTO_REFERENCE_USD - 1) / 0.25, -1, 1);
    return {
      signal,
      summary: `Ethereum $${price.toLocaleString("en-US", { maximumFractionDigits: 2 })} vs planar reference $${CRYPTO_REFERENCE_USD.toLocaleString("en-US")}`,
      metric: { ethPriceUsd: price, referenceUsd: CRYPTO_REFERENCE_USD },
    };
  }

  if (categoryId === "search") {
    const count = largestArrayLength(output);
    if (!count) return null;
    const signal = clamp((count - 4) / 6, -1, 1);
    return {
      signal,
      summary: `${count} live web results for the relic-demand rumor`,
      metric: { resultCount: count },
    };
  }

  if (categoryId === "news") {
    const { positive, negative, neutral } = countSentimentLabels(output);
    const total = positive + negative + neutral;
    if (!total) return null;
    const signal = clamp((positive - negative) / Math.max(1, positive + negative), -1, 1);
    return {
      signal,
      summary: `Headlines: ${positive} positive, ${negative} negative, ${neutral} neutral`,
      metric: { positive, negative, neutral },
    };
  }

  return null; // weather and anything unknown: no signal, honest fallback
}

export function quoteForCategory(categoryId, itemId) {
  const category = APPRAISAL_CATEGORIES[categoryId];
  if (!category) return null;
  return {
    category: category.id,
    label: category.label,
    rumor: category.rumor,
    itemId,
    provider: category.provider,
    endpoint: category.endpoint,
    pricingModel: category.pricingModel,
    quotedCostUsd: category.quotedCostUsd,
    priceCapUsd: APPRAISAL_PRICE_CAP_USD,
    scryingFeeCoins: scryingFeeCoins(category.quotedCostUsd),
    maxShiftPct: MAX_SHIFT * 100,
    enabled: category.enabled,
    disabledReason: category.disabledReason ?? null,
    // Quote is served from spike-cached inspect metadata: no Monid call, $0.
    quoteSource: "cached-inspect (2026-12-15 spike)",
  };
}
