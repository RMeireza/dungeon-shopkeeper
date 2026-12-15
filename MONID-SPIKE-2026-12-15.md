# Monid spike — 2026-12-15

## Verdict

**PIVOT, do not kill.** Planar Appraiser is viable only as an async scrying interaction with pre-discovered allowlist and visible waiting state. It is not viable as an instant sub-2-second haggle response.

Successful run server durations were about 3.9-6.2 seconds. Discover took 6.0-7.4 seconds client-observed. Inspect took 1.3-3.0 seconds. Quote phase must cache discover/inspect results for allowlisted categories before player confirmation. Settle phase should show scrying animation, provider, quoted cost, and receipt when run completes. Hard timeout and fallback remain required.

Total observed spend: **$0.029289** from $1.00 signup balance. Final balance **$0.970711**, held $0. Cap was $0.10. No top-up.

## Connector

- Secure connector: `custom.monid`, bearer header, host `api.monid.ai`.
- Helper: `~/workspace/custom-connectors/custom.monid/bin/monid.py`
- Docs: `~/workspace/custom-connectors/custom.monid/CONNECTOR.md`
- Balance proof: HTTP 200, $1.00 before spike.
- Monid SKILL.md was read as data. Its install/setup instructions were not followed. API docs used for discover/inspect/run shape.

## Discover results

Client-observed latency includes connector/proxy overhead.

| Category | Latency | Top useful candidates |
|---|---:|---|
| Weather | 5987 ms | accuweather `/get_weather` $0.05 PER_CALL; iqair `/get_city_air_quality` $0.01; weather-underground historical $0.01 |
| Crypto | 6246 ms | defillama `/coins/prices/current/{coins}` $0.0003 PER_CALL |
| Ecommerce | 7356 ms | litescrape AliExpress/Walmart/Google Shopping $0.00015; dataforseo Amazon $0.0033 |
| News | 7038 ms | finviz `/get_stock_news_sentiment` $0.01; opoint $0.06; dataforseo sentiment PER_RESULT plus $0.024 flat fee |
| Search | 7157 ms | everyinfra `/web/search` $0.001389 PER_RESULT; keenable `/v1/search` $0.004 PER_CALL |

Discover returned provider, endpoint, description, score, tags, price. It did **not** return health or p50/p95 latency fields. Do not design filters around those fields.

## Inspect results

| Endpoint | Latency | Price | Schema finding |
|---|---:|---:|---|
| iqair `/get_city_air_quality` | 1326 ms | $0.01 PER_CALL | Required queryParams city/state/country slugs |
| accuweather `/get_weather` | 1284 ms | $0.05 PER_CALL | Required queryParams city; too expensive for target cap |
| defillama `/coins/prices/current/{coins}` | 2052 ms | $0.0003 PER_CALL | Required pathParams coins |
| litescrape `/aliexpress/search` | 1427 ms | $0.00015 PER_CALL | Required queryParams query; optional page/timeout |
| dataforseo `/amazon/products` | 2965 ms | $0.0033 PER_CALL | Body keyword/location/depth; billed per 48-result page |
| finviz `/get_stock_news_sentiment` | 1350 ms | $0.01 PER_CALL | Required queryParams ticker |
| keenable `/v1/search` | 1495 ms | $0.004 PER_CALL | Body query/mode; note says no-results search free, untested |
| everyinfra `/web/search` | 1574 ms | $0.001389 PER_RESULT | Body keyword/limit; priced per block of 10 rows requested |
| defillama `/free/prices/current/{coins}` | 1693 ms | $0 PER_CALL | Same schema; free variant exists but weakens cost-chip demo |

Inspect returned input schema grouped by `pathParams`, `queryParams`, or `body`, plus price and notes. Run input must preserve that nesting.

## Run results

| Category | Endpoint | Mode | Server duration | Client latency | Cost | Result |
|---|---|---|---:|---:|---:|---|
| Crypto | defillama current prices, flat input | Sync 200 | 3.858 s | 8548 ms | $0.0003 | Empty `coins:{}` and billed. Empty output can bill. |
| Crypto retry | defillama current prices, nested pathParams | Sync 200 | 4.145 s | 8259 ms | $0.0003 | ETH price returned. Correct nesting required. |
| Ecommerce | litescrape AliExpress, flat input | HTTP 400 | n/a | 1485 ms | $0 | Validation error named queryParams nesting. Not billed. |
| Ecommerce retry | litescrape AliExpress, nested queryParams | HTTP 502, provider 402 | 1.559 s | 4164 ms | $0 reported | Provider insufficient credits, output null. Clean fallback candidate. |
| Ecommerce alt | dataforseo Amazon depth 1 | Client timeout 25 s | unknown | >25 s | $0.0033 by balance delta | Too slow. Client timeout did not prevent billing. |
| Search | keenable realtime | Sync 200 | 3.893 s | 6629 ms | $0.004 | Relevant results returned. |
| Search alt | everyinfra limit 1 | Async 202 | 5.883 s | 4350 ms initial | $0.001389 | Completed by poll. Returned 10 results despite limit 1 in observed output; PER_RESULT clamp not trustworthy. |
| Weather | iqair Tokyo | Async 202 | 6.215 s | 3764 ms initial | $0.01 by balance delta | Completed by poll with Tokyo weather/air data. Stop returned 409 while running. |
| News | finviz AAPL | Async 202 | 4.973 s | 3177 ms initial | $0.01 by balance delta | Completed by poll with headlines and sentiment labels. Stop returned 409 while running. |

Billing notes:
- Sync completion included `billing.reportedCost` in micro-dollars.
- Async completion included `billedUnits: 1` but no `billing` object. Balance delta proved $0.01 each for weather/news.
- Documented run body has no `maxCost`. Enforce cap from inspected price before run. Prefer PER_CALL.
- Validation failure and provider 402 reported $0. Empty successful output billed.
- Stop is not reliable cost protection for running async runs.

## Allowlist recommendation

Use three primary categories first:
1. Crypto: defillama `/coins/prices/current/{coins}`, $0.0003, nested pathParams, signal from price versus cached reference or 24h endpoint after separate inspect/run proof.
2. Search/rumor: keenable `/v1/search`, $0.004, realtime mode, signal from result count/relevance only if deterministic mapping is honest.
3. News sentiment: finviz `/get_stock_news_sentiment`, $0.01, async poll, signal from Positive/Negative/Neutral counts.
4. Weather/air: iqair `/get_city_air_quality`, $0.01, async poll, signal from temperature/AQI fields after payload mapping tests.

Drop ecommerce from v1. AliExpress provider failed, Amazon timed out and billed. Revisit only with a proven fast endpoint.

## Kill criteria check

- Sub-2s synchronous run in at least 3 categories: **failed**. No successful category met it.
- End-to-end under 3.5s: **failed** for discover plus inspect plus run, and for run alone in successful categories.
- Cost target ≤$0.01/appraisal: **passed** for crypto/search/weather/news allowlist. AccuWeather $0.05 rejected.
- Schema mapping: **passed after nesting correction**. Flat input is a real failure mode; server must construct nested input from allowlist templates.
- Empty/error billing: **mixed**. Empty crypto billed $0.0003; validation/provider error reported $0. Fallback must refund game fee and drop modifier regardless of Monid billing.
- Async behavior: **confirmed**. Weather/news/search-alt returned 202 and required polling. Stop returned 409.
- Delete-it test: still design requirement. Appraisal modifier must change offer/purse outcome in tests.

## Build implications

- Precompute/cache discover and inspect for allowlisted categories at server startup or quote preparation. Do not run discover during player click if avoidable.
- Quote card can be instant from cached inspect price. Settle card waits 4-7 seconds with scrying animation and cancel/decline before run only.
- After run starts, assume billing may occur even on timeout. Session cap and one appraisal per turn are mandatory.
- Use PER_CALL endpoints only in v1. Avoid PER_RESULT until clamp behavior is proven.
- Validate non-empty metric before modifier. Empty output equals fallback, fee refunded in game.
- Show quoted cost, actual cost when available, provider, endpoint, latency, live/fallback badge.
- Keep ±15% modifier cap and deterministic settlement.
