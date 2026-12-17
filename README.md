# Dungeon Shopkeeper — haggle with death, rendered live in OpenUI Lang

**▶ Play it now: https://dungeon-shopkeeper.vercel.app** — no login, no
install, phone-friendly. OpenUI Buildathon, Application track +
Best Use of Monid.

The dungeon opens in 3 days. Your survival kit (Reaper Sword + Healing
Potion + Slime Buddy) lists at **147 coins. Your purse holds 120.** The
reaper shopkeeper defends his margin floor, insults snap prices FIRM,
stock sells out, and the purse is a hard budget — so the only way in is
to haggle well. Every haggle screen is **streamed live as OpenUI Lang**
from the model and rendered by registered components, while
deterministic game code owns every price, coin, and verdict: the model
can dress the counter, it cannot move a number. Before you offer, the
**Planar Appraiser** can verify a live external signal through **Monid**
(quote free, settle capped at $0.01) and shift the price by a
hard-clamped ±15% — appraising changes the optimal offer, so it is a
real decision, not flavor.

## Judge golden path (~90 seconds, exact taps)

1. **(0:00) Open the live link.** Tap **New game** (bottom) for a clean
   run: Day 1/3, 120 coins, patience ♥♥♥. Wait for the haggle badge to
   read **“Live OpenUI Lang”** (it streams first). That badge is the
   proof this screen was just generated, not pre-baked.
2. **(0:10) Reaper Sword (95) is selected. Appraise it.** In the Planar
   Appraiser card tap **“Appraise Reaper Sword — get scrying quote
   (free)”**. The quote card shows provider/endpoint, estimated USD
   cost, the $0.01 hard cap, and the 1-coin scrying fee. Tap
   **“Confirm — pay 1 coins & scry”** (declining is free). A few
   seconds later the receipt lands: **VERIFIED** with the signal,
   actual cost, and the bounded price shift — or an honestly labeled
   **FALLBACK** with the fee refunded and the price unchanged. Either
   outcome is the design working; only VERIFIED moves the price.
3. **(0:35) Haggle the sword down: Fair offer → Fair offer → Near ask →
   Buy.** This sequence wins at *any* appraisal outcome (verified by
   simulation over every shifted sword price, 81–110, plus the
   no-shift fallback): total spend including the scrying fee stays
   ≤ 100 coins. Watch the keeper counter each time and never cross his
   margin floor. Do **not** tap Lowball on this run — an insult snaps
   the price back to list, FIRM, and costs patience (try it after
   winning, on a fresh game).
4. **(0:55) Healing Potion: Fair offer ×3 → Buy (18). Slime Buddy:
   Fair offer ×3 → Buy (13).** The kit checklist ticks complete and
   the **“Ready for the dungeon”** panel shows the score breakdown
   (coins left + stash value + 50 win bonus).
5. **(1:20) Expand “OpenUI Lang received for this turn”** under the
   haggle panel to inspect the raw Lang the model streamed for the
   current screen — components, actions, and no model-owned numbers.

If the badge ever reads **“Deterministic fallback”**, the model or
network failed and the game switched to clearly labeled local controls
— the same taps still work and fallback is never dressed up as live.
Tap **New game** to retry the live stream. Timing note: each haggle
turn streams from the free Gateway model, so a slow turn stretches the
90 seconds; the tap sequence itself is fixed.

**How to win (the math):** collect the kit before the dungeon opens
after Day 3. List 147 > purse 120, so haggling is mandatory
(rebalanced Dec 14 after phone playtest: 100 was too tight; 150 was
rejected because the kit would fit at list prices with no haggling).
Skipping appraisal, Fair offers ×3 per item buy at 62 + 18 + 13 = 93,
leaving 27 coins, score 224; even cautious Near-ask ×3 haggling totals
119 and wins with 1 coin left.
ROUTE BALANCE (Dec 14, enumerated in test.js over every offer-chip
purchase plan): exactly three viable win-route families fit 120 coins.
1) Honest haggling (no chest, no lowball), min 93, best score 224.
2) Lowball a small item (insult snaps price back to list, FIRM; fewer
taps), min 62+18+22 = 102, score 215.
3) Hidden chest route: buying the Mystery Chest on Day 2 or 3 triggers
it open (Slime Buddy hops out, chest consumed, +25 secret bonus, once
per run), min 36+62+18 = 116, score 226. Day 1 chest does nothing.
No UI copy spoils the trigger; reveal is bubble/toast/goal-line only
after it fires. Hybrids fail: chest+lowball min 128, kit+extra chest
min 129, no-haggle 147.
Score = coins left + stash list value, +50 win
bonus. Lose by sleeping after Day 3 with an incomplete kit, or by spending so
much the missing kit is unaffordable even at defended floor prices.

## Live OpenUI Lang haggle screen (organizer fix, Dec 15)

The haggle screen is now rendered live from OpenUI Lang model output on every
turn. This is not pre-generated dialogue:

- `live/src/openui-library.jsx` registers `HagglePanel`, `KeeperLine`,
  `PriceBoard`, `LowballButton`, `FairOfferButton`, `NearAskButton`, and
  `BuyButton` with `@openuidev/react-lang` (`defineComponent`, Zod props,
  `createLibrary`), plus custom `@MakeOffer(index)` and `@BuyItem()` actions.
- `npm run spec` serializes that library to `api/openui.spec.json` with the
  OpenUI CLI. `api/haggle.js` builds the cloud system prompt with
  `generateSystemPrompt({ cloud: true, library: spec })` from
  `@openuidev/lang-core`, so the OpenUI Gateway validates/repairs the output
  against the registered components while it streams.
- The server endpoint calls the free `google/gemini-3.6-flash-free` Gateway
  model with `stream: true`, unwraps the Gateway content markers, and streams
  plain OpenUI Lang to the browser. The React `Renderer` draws it progressively
  with `isStreaming`.
- Deterministic `game.js` remains the only source of truth for prices, offer
  amounts, stock, patience, coins, verdicts, and buy eligibility. Model props
  carry only title, mood, keeper line, ordering, and button labels. Registered
  components read the authoritative snapshot themselves, and clicks are
  turn-bound and revalidated before `ShopGame.haggle` or `ShopGame.buy` runs.
- If the model, Gateway, or network fails, or required components are missing,
  the UI switches to a clearly labeled deterministic fallback. Fallback is
  never presented as live OpenUI Lang. The received Lang for the current turn
  is inspectable in the page under “OpenUI Lang received for this turn.”
- Verified Dec 15: 10/10 live free-model turns parsed with zero parser errors
  and all required components across open, counter, greedy/FIRM, sold-out,
  closed, over-budget, and won states. Browser click-through verified
  Reaper Sword 95 → Fair offer counter 76 → buy, purse 120 → 44, stock 2 → 1.
  Proof screenshots were captured locally (`proof-live-*.png`,
  `proof-appraisal-*.png`); they are not committed to this repository,
  so judge the live site and the in-page Lang inspector instead.

### Deploy the live version

The Thesys key must stay server-side, so the live version needs the included
serverless endpoint. Vercel is preconfigured in `vercel.json`:

1. Import this repository into Vercel. Framework preset: Vite. Build command:
   `npm run build`. Output directory: `dist`.
2. In Vercel Project Settings → Environment Variables, add
   `THESYS_API_KEY` with the Thesys/OpenUI Gateway key. Optionally add
   `THESYS_MODEL=google/gemini-3.6-flash-free`.
3. Deploy, open the production URL, select Reaper Sword, and confirm the badge
   reads “Live OpenUI Lang” before updating the submission demo link.

Do not put the key in browser code, a `VITE_` variable, GitHub, or chat.

## Planar Appraiser — Best Use of Monid (live, verified Dec 16)

Live at https://dungeon-shopkeeper.vercel.app. Production verification
Dec 16: quote → settle on Reaper Sword returned VERIFIED via DefiLlama,
actual cost $0.0003, price shift −12% applied, scrying fee not refunded.

During haggling the player can appraise the selected relic before offering.
Monid is load-bearing, not flavor: a verified external signal shifts the
item's price by a deterministic, hard-clamped ±15% (never below the margin
floor, never above 115% of list), so appraising changes the optimal offer
and the purse outcome. Removing Monid removes that decision.

Quote → Settle, two phases (`api/appraise.js`, rules in
`live/src/appraisal.js`):

1. **Quote ($0, instant).** Served from allowlist metadata cached from the
   Dec 15 spike (`MONID-SPIKE-2026-12-15.md`): provider, endpoint, inspected
   PER_CALL price. The quote card shows provider/endpoint, estimated USD
   cost, hard cap, and the scrying fee in coins before the player commits.
   Declining costs nothing. Quotes are HMAC-signed, single-use, 60-second.
2. **Settle (only phase that can spend).** Server re-inspects the endpoint
   live via Monid and refuses to run unless it is PER_CALL and the inspected
   price is ≤ $0.01. Run input is built server-side from the allowlist
   template with the nested `pathParams`/`queryParams`/`body` shape proven
   in the spike; the browser never supplies provider, endpoint, input,
   signal, or modifier. Async HTTP 202 runs are polled inside a bounded
   deadline with a visible scrying state (spike runs took ~4–7s).
3. **Receipt.** OpenUI Lang `AppraisalReceiptCard` (plus
   `MonidProvenanceChip`, `CostPill`, `ScryingQuoteCard`, `ScryingState`,
   registered in `live/src/openui-library.jsx`) shows the verified signal
   summary, provider/endpoint, latency, actual cost when Monid reports it
   (otherwise honestly "cost pending", never an invented $0), the modifier
   applied, and fee state. Components read every number from authoritative
   server/game state; Lang text carries only labels and reaction, so numeric
   tampering is impossible by design.
4. **Fallback.** Provider error, timeout, empty/unusable output, cap block,
   expired/replayed quote, or missing key settles as labeled FALLBACK
   (Planar Static): no modifier, scrying fee refunded in game, haggle
   continues. A client timeout is never claimed to prevent Monid billing
   (the spike showed a timed-out run still billed; stop returned 409).

Allowlist v1 (spike-proven, PER_CALL only): DefiLlama crypto
`/coins/prices/current/{coins}` $0.0003, Keenable search `/v1/search`
$0.004, Finviz news sentiment `/get_stock_news_sentiment` $0.01. IQAir
weather `/get_city_air_quality` $0.01 is present but **disabled** in v1:
the spike proved the endpoint and its `city`/`state`/`country` slug fields
but did not record the exact slug values, and we do not guess provider
inputs. Ecommerce was dropped after the spike (provider failure + a
25s billed timeout). One appraisal per item per day; fee mapping is
deterministic (crypto 1 coin, search 2, news 5).

Env: add `MONID_API_KEY` in Vercel Project Settings → Environment Variables
(Production), value from the password manager — never in chat, GitHub, or a
`VITE_` variable. Without it, settle returns honest FALLBACK. Local proof
without spending: open the built app with `?mockAppraisal=1` — clearly
labeled MOCK fixture quote/receipt, not live Monid data. Tests:
`live/test/appraisal.test.js` (mocked fetch: cap rejection, allowlist-only
routing, ±15% clamp, fallback refund, empty/error output, async polling,
single-use/expiry, key never in responses).

## Run
Live version: `npm install`, set `THESYS_API_KEY` (and `MONID_API_KEY`
for live appraisal; without it appraisal settles as honest FALLBACK)
in the server environment, then deploy or run behind a server that
provides `/api/haggle` and `/api/appraise`. Static legacy
version: open `index.html` in any browser (no build step). Tests: `npm test`
(143 deterministic economy checks plus live-haggle state/action/stream tests).

## Legacy static version (`index.html`, polished Dec 13)

The list below describes the offline static build only. The live React
app above shares the same deterministic `game.js` economy and offer
chips, but does not carry the static build's sound, localStorage
persistence, SAVE badges, or double-tap reset — its controls are
**End day** and **New game**, and a reload starts a fresh run.
- Shop screen with Dec 12 sprites (Gemini-generated sheet, cut by Atlas; not
  azeriem's drawing), how-to strip, keyboard-accessible item cards
- Haggle flow: offer chips Lowball 25% (risky) / Fair 60% / Near ask 85%;
  counters never break the margin floor (cost + 25%); a lowball insult withdraws any discount (price snaps back to list,
  FIRM, patience lost); a 4th haggle also makes the price FIRM. (Offer tiers
  fixed Dec 13: the old 50% chip could never trigger the greedy refusal.)
- SAVE badge on discounted items, haggles-used counter, buy toast, reset
  button (double-tap confirm), panel scrolls into view on select
- Hard budget: buy button disables and price turns red when over your coins
- Goal card with kit checklist, Day 1/3, live coins/stash-value/score bar;
  YOU WIN / GAME OVER end panel with score breakdown and Play again. Zero
  patience closes the shop until tomorrow.
- Persistence: coins/stash/day/status/secret state survive reload
  (localStorage, save v4; older saves restart fresh); next-day restock
- Sound: synthesized WebAudio SFX, no audio assets (tap, counter chime,
  greedy/FIRM thud, buy coins, win fanfare, mocking wah-wah trombone on
  game over). Header mute toggle persisted in localStorage; AudioContext
  starts only on first tap (autoplay-safe)

## Legacy static dialogue wrap (superseded by live OpenUI Lang above)
- `gateway/generate_haggle.py`: one short Thesys chat/completions call
  (server-side key, never printed) writing `demo/haggle-spec.json` +
  `demo/generated-spec.js`. Default model is the free
  `google/gemini-3.6-flash-free` — verified Dec 13, generation ok at zero
  balance, no credits/BYOK needed (paid c1 models 429 on zero balance).
  `index.html` loads the generated spec (greeting/banner/pitch/greedy/
  counter/accept/sold-out lines), else static fallback; works offline/
  file://. Footer badge names the live source and model.
- Static-build screenshots were captured locally under `demo/`
  (headless Chromium, file://) and are not committed to this repository.

## Status (updated Dec 17)
Submitted Dec 14 (Application track, X post done, demo video uploaded);
organizer-required live OpenUI Lang haggle fix saved Dec 15 and live at
https://dungeon-shopkeeper.vercel.app, with the Vercel live URL on the
burnthechat entry. Planar Appraiser (Best Use of Monid) deployed and
production-verified Dec 16 (VERIFIED, DefiLlama, $0.0003, −12% shift);
Best Use of Monid selected and saved on the entry Dec 16, one-line field
with live URL saved.
Re-verified Dec 17: `npm test` passes (143 economy checks + 24 node
tests), `npm run build` succeeds, and the production URL serves the
live app (Day 1/3, 120 coins, Planar Appraiser card, Lang inspector).
Entries close Dec 21 14:59 WIB (organizer fix deadline Dec 20).
License: MIT (see `LICENSE`).
