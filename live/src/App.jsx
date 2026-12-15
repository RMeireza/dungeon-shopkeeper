import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import "../../game.js";
import { AppraisalContext, HaggleSnapshotContext, haggleLibrary } from "./openui-library.jsx";
import { langHasRequiredComponents, sanitizeSnapshot, validateHaggleAction } from "./haggle-state.js";
import { APPRAISAL_CATEGORIES, applyShiftToPrice } from "./appraisal.js";

// Local proof/demo fixture only, enabled explicitly with ?mockAppraisal=1 and
// labeled MOCK in the UI. Never presented as live Monid data.
const MOCK_APPRAISAL = new URLSearchParams(window.location.search).has("mockAppraisal");

const S = window.ShopGame;

function snapshotFor(game, selectedId, turn, verdict, message) {
  const item = S.CATALOG.find((c) => c.id === selectedId);
  const state = game.items.find((i) => i.id === selectedId);
  return sanitizeSnapshot({
    turnId: `turn-${turn}`,
    itemId: item.id,
    itemName: item.name,
    blurb: item.blurb,
    listPrice: item.list,
    currentPrice: state.price,
    stock: state.stock,
    coins: game.coins,
    patience: game.patience,
    day: game.day,
    hagglesUsed: state.haggles,
    firm: state.firm,
    status: game.status,
    verdict,
    message,
    offers: S.OFFER_RATIOS.map((ratio, index) => ({
      index,
      label: S.OFFER_LABELS[index],
      amount: Math.max(1, Math.round(state.price * ratio)),
    })),
  });
}

export default function App() {
  const [game, setGame] = useState(() => S.newGame());
  const [selectedId, setSelectedId] = useState("sword");
  const [turn, setTurn] = useState(1);
  const [verdict, setVerdict] = useState("open");
  const [message, setMessage] = useState("Choose an item, then make me an offer, hero.");
  const [lang, setLang] = useState("");
  const [liveState, setLiveState] = useState("streaming");
  const [liveError, setLiveError] = useState("");
  const [parseErrors, setParseErrors] = useState([]);
  const abortRef = useRef(null);
  // Planar Appraiser state machine: idle -> quote -> scrying -> settled.
  const [appraisalPhase, setAppraisalPhase] = useState("idle");
  const [appraisalCategory, setAppraisalCategory] = useState("crypto");
  const [appraisalQuote, setAppraisalQuote] = useState(null);
  const [appraisalReceipt, setAppraisalReceipt] = useState(null);
  const [appraisalError, setAppraisalError] = useState("");
  const [appraisedKeys, setAppraisedKeys] = useState([]); // `${day}:${itemId}`, once per item per day

  const snapshot = useMemo(
    () => snapshotFor(game, selectedId, turn, verdict, message),
    [game, selectedId, turn, verdict, message],
  );
  const goal = S.goalProgress(game);
  const score = S.score(game);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    setLang("");
    setParseErrors([]);
    setLiveError("");
    setLiveState("streaming");

    (async () => {
      try {
        const response = await fetch("/api/haggle", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ snapshot }),
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`Live haggle endpoint returned ${response.status}`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let accumulated = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          accumulated += decoder.decode(value, { stream: true });
          setLang(accumulated);
        }
        accumulated += decoder.decode();
        setLang(accumulated);
        if (!langHasRequiredComponents(accumulated, snapshot)) {
          throw new Error("Model output was missing a required haggle component");
        }
        setLiveState("ready");
      } catch (error) {
        if (controller.signal.aborted) return;
        setLiveState("fallback");
        setLiveError(error instanceof Error ? error.message : "Live model unavailable");
      }
    })();

    return () => controller.abort();
    // snapshot identity changes only when deterministic state/turn changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.turnId]);

  const advance = useCallback((nextGame, nextVerdict, nextMessage) => {
    setGame({ ...nextGame, items: nextGame.items.map((i) => ({ ...i })), stash: { ...nextGame.stash } });
    setVerdict(nextVerdict);
    setMessage(nextMessage);
    setTurn((t) => t + 1);
  }, []);

  const handleAction = useCallback(
    (event) => {
      const checked = validateHaggleAction(event, snapshot);
      if (!checked.ok) {
        setLiveError(`Ignored stale or invalid action: ${checked.reason}`);
        return;
      }
      if (checked.kind === "offer") {
        const result = S.haggle(game, selectedId, checked.amount);
        advance(game, result.verdict, result.message);
      } else {
        const result = S.buy(game, selectedId);
        advance(game, result.ok ? "sold" : result.reason, result.message);
      }
    },
    [advance, game, selectedId, snapshot],
  );

  const fallbackAction = (type, index) =>
    handleAction({ type, params: { index, turnId: snapshot.turnId } });

  const appraisalKey = `${game.day}:${selectedId}`;
  const appraisalUsed = appraisedKeys.includes(appraisalKey);
  const canAppraise =
    game.status === "playing" && snapshot.stock > 0 && game.patience > 0 && !snapshot.firm && !appraisalUsed;

  const requestQuote = useCallback(async () => {
    setAppraisalError("");
    setAppraisalReceipt(null);
    try {
      let data;
      if (MOCK_APPRAISAL) {
        const c = APPRAISAL_CATEGORIES[appraisalCategory];
        data = {
          quoteToken: "mock",
          quote: {
            category: c.id, label: c.label, rumor: c.rumor, provider: c.provider, endpoint: c.endpoint,
            quotedCostUsd: c.quotedCostUsd, priceCapUsd: 0.01,
            scryingFeeCoins: appraisalCategory === "news" ? 5 : appraisalCategory === "search" ? 2 : 1,
            maxShiftPct: 15, enabled: c.enabled, disabledReason: c.disabledReason ?? null,
          },
        };
      } else {
        const response = await fetch("/api/appraise", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phase: "quote", category: appraisalCategory, itemId: selectedId, turnId: snapshot.turnId }),
        });
        data = await response.json();
        if (!response.ok) throw new Error(data.error || `Quote failed (${response.status})`);
      }
      setAppraisalQuote({ ...data.quote, quoteToken: data.quoteToken, itemId: selectedId });
      setAppraisalPhase("quote");
    } catch (error) {
      setAppraisalError(error instanceof Error ? error.message : "Quote failed");
      setAppraisalPhase("idle");
    }
  }, [appraisalCategory, selectedId, snapshot.turnId]);

  const settleAppraisal = useCallback(async () => {
    if (!appraisalQuote) return;
    setAppraisalPhase("scrying");
    setAppraisalError("");
    const started = Date.now();
    try {
      let receipt;
      if (MOCK_APPRAISAL) {
        await new Promise((resolve) => setTimeout(resolve, 1800));
        receipt = appraisalQuote.enabled
          ? {
              status: "VERIFIED", category: appraisalQuote.category, itemId: selectedId,
              provider: appraisalQuote.provider, endpoint: appraisalQuote.endpoint,
              quotedCostUsd: appraisalQuote.quotedCostUsd, actualCostUsd: appraisalQuote.quotedCostUsd,
              costNote: "MOCK fixture receipt, not live Monid data", latencyMs: Date.now() - started,
              scryingFeeCoins: appraisalQuote.scryingFeeCoins, feeRefunded: false,
              signal: -0.83, shift: -0.1,
              summary: "MOCK: Ethereum $2,375 vs planar reference $3,000",
            }
          : {
              status: "FALLBACK", fallbackReason: "category-disabled", category: appraisalQuote.category,
              provider: appraisalQuote.provider, endpoint: appraisalQuote.endpoint,
              quotedCostUsd: appraisalQuote.quotedCostUsd, actualCostUsd: null,
              costNote: "MOCK fixture receipt, not live Monid data", latencyMs: Date.now() - started,
              scryingFeeCoins: appraisalQuote.scryingFeeCoins, feeRefunded: true, signal: 0, shift: 0,
              summary: "Planar static. The scrying fee is refunded and the price is unchanged.",
            };
      } else {
        const response = await fetch("/api/appraise", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phase: "settle", quoteToken: appraisalQuote.quoteToken }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Settle failed (${response.status})`);
        receipt = data.receipt;
      }
      setAppraisalReceipt(receipt);
      setAppraisalPhase("settled");
      if (receipt.status === "VERIFIED") {
        // Deterministic settlement: fee leaves the purse and the bounded
        // shift moves the price here, in game code. Fallback changes
        // nothing (fee refunded = never net-deducted).
        const catalogItem = S.CATALOG.find((c) => c.id === selectedId);
        const nextGame = { ...game, items: game.items.map((i) => ({ ...i })), stash: { ...game.stash } };
        const state = nextGame.items.find((i) => i.id === selectedId);
        const oldPrice = state.price;
        state.price = applyShiftToPrice({
          currentPrice: state.price, listPrice: catalogItem.list,
          floorPrice: S.floorPrice(catalogItem), shift: receipt.shift,
        });
        nextGame.coins = Math.max(0, nextGame.coins - receipt.scryingFeeCoins);
        setAppraisedKeys((keys) => [...keys, appraisalKey]);
        advance(nextGame, "appraised",
          `The planes have spoken: ${catalogItem.name} ${oldPrice} → ${state.price} coins. Now haggle, hero.`);
      }
    } catch (error) {
      setAppraisalError(error instanceof Error ? error.message : "Appraisal failed safely; fee refunded, price unchanged.");
      setAppraisalPhase("idle");
    }
  }, [advance, appraisalKey, appraisalQuote, game, selectedId]);

  // Appraisal cards render through the same OpenUI Lang Renderer as the
  // haggle screen. The Lang template below carries only labels/reaction;
  // every number is read by the components from AppraisalContext (server
  // quote/receipt), so model-style text can never tamper with cost/modifier.
  const appraisalContext =
    appraisalPhase === "quote" && appraisalQuote
      ? { phase: "QUOTE", ...appraisalQuote }
      : appraisalPhase === "scrying" && appraisalQuote
        ? { phase: "SCRYING", ...appraisalQuote }
        : appraisalPhase === "settled" && appraisalReceipt
          ? { phase: "SETTLED", ...appraisalReceipt }
          : null;
  const appraisalLang =
    appraisalPhase === "quote"
      ? 'root = HagglePanel("Planar Appraiser", "dry", [card])\ncard = ScryingQuoteCard("Scrying quote", "Pay the fee, or haggle blind. Your funeral either way.", [chip, cost])\nchip = MonidProvenanceChip("via Monid")\ncost = CostPill("Scrying fee")'
      : appraisalPhase === "scrying"
        ? 'root = HagglePanel("Planar Appraiser", "dry", [card])\ncard = ScryingState("Scrying the planes…")'
        : appraisalPhase === "settled"
          ? 'root = HagglePanel("Planar Appraiser", "dry", [card])\ncard = AppraisalReceiptCard("Appraisal receipt", "The planes do not haggle. I, unfortunately, do.", [chip, cost])\nchip = MonidProvenanceChip("via Monid")\ncost = CostPill("Scrying fee")'
          : "";

  return (
    <main className="app">
      <header className="hero">
        <div>
          <p className="eyebrow">OpenUI Lang · live haggle screen</p>
          <h1>Dungeon Shopkeeper</h1>
          <p>Assemble the survival kit in 3 days. The model renders each haggle screen live; deterministic game code owns every price.</p>
        </div>
        <div className="stats">
          <span>Day {game.day}/3</span>
          <span>{game.coins} coins</span>
          <span>Patience {"♥".repeat(game.patience)}{"♡".repeat(3 - game.patience)}</span>
          <span>Score {score.total}</span>
        </div>
      </header>

      <section className="goal" aria-label="Survival kit goal">
        {goal.kit.map((item) => (
          <span key={item.id} className={item.done ? "done" : ""}>
            {item.done ? "✓" : "○"} {item.name}
          </span>
        ))}
        <span className="status-pill">{game.status}</span>
      </section>

      {game.status !== "playing" ? (
        <section className="end-card">
          <h2>{game.status === "won" ? "Ready for the dungeon" : "The dungeon opened"}</h2>
          <p>{game.endReason}</p>
          <p>Final score: {score.total} ({score.coins} coins + {score.stashValue} stash{score.winBonus ? ` + ${score.winBonus} win bonus` : ""}{score.secretBonus ? ` + ${score.secretBonus} secret bonus` : ""})</p>
        </section>
      ) : null}

      <section className="shop-grid" aria-label="Shop items">
        {S.CATALOG.map((item) => {
          const state = game.items.find((i) => i.id === item.id);
          return (
            <button
              key={item.id}
              type="button"
              className={`item-card ${selectedId === item.id ? "selected" : ""}`}
              onClick={() => {
                setSelectedId(item.id);
                setAppraisalPhase("idle"); setAppraisalQuote(null); setAppraisalReceipt(null);
                setVerdict("open");
                setMessage(item.blurb);
                setTurn((t) => t + 1);
              }}
            >
              <img src={item.sprite} alt="" />
              <strong>{item.name}</strong>
              <span>{state.price} coins{state.firm ? " · FIRM" : ""}</span>
              <small>{state.stock > 0 ? `${state.stock} in stock` : "Sold out"}</small>
            </button>
          );
        })}
      </section>

      <section className="live-shell" aria-live="polite">
        <div className="live-heading">
          <h2>Haggle</h2>
          <span className={`live-badge ${liveState}`}>
            {liveState === "streaming" && "Streaming OpenUI Lang…"}
            {liveState === "ready" && "Live OpenUI Lang"}
            {liveState === "fallback" && "Deterministic fallback"}
          </span>
        </div>

        {liveState === "fallback" ? (
          <div className="fallback-panel">
            <p className="keeper-line">“{message}”</p>
            <p><strong>{snapshot.itemName}: {snapshot.currentPrice} coins</strong> · stock {snapshot.stock} · purse {snapshot.coins}</p>
            <div className="fallback-offers">
              {snapshot.offers.map((offer) => (
                <button key={offer.index} type="button" disabled={!snapshot.canHaggle} onClick={() => fallbackAction("MakeOffer", offer.index)}>
                  <strong>{offer.amount} coins</strong><span>{offer.label}</span>
                </button>
              ))}
            </div>
            <button type="button" className="buy-button" disabled={!snapshot.canBuy} onClick={() => fallbackAction("BuyItem")}>
              Buy · {snapshot.currentPrice} coins
            </button>
            {liveError ? <p className="error-note">{liveError}. The game remains playable with deterministic controls.</p> : null}
          </div>
        ) : (
          <HaggleSnapshotContext.Provider value={snapshot}>
            <Renderer
              library={haggleLibrary}
              response={lang}
              isStreaming={liveState === "streaming"}
              onAction={handleAction}
              onError={setParseErrors}
            />
          </HaggleSnapshotContext.Provider>
        )}

        <section className="appraiser" aria-label="Planar Appraiser">
          <div className="live-heading">
            <h3>🔮 Planar Appraiser{MOCK_APPRAISAL ? " (MOCK)" : ""}</h3>
            <span className="live-badge">via Monid · cap $0.01</span>
          </div>
          <p className="appraisal-note">
            Pay a scrying fee to verify a live planar signal before haggling. The price shifts at most
            ±15% by deterministic rules; fallback refunds the fee. Once per item per day.
          </p>
          <div className="appraisal-categories" role="group" aria-label="Appraisal category">
            {Object.values(APPRAISAL_CATEGORIES).map((c) => (
              <button
                key={c.id}
                type="button"
                className={appraisalCategory === c.id ? "selected" : ""}
                disabled={!c.enabled || appraisalPhase === "scrying"}
                title={c.enabled ? c.rumor : c.disabledReason}
                onClick={() => setAppraisalCategory(c.id)}
              >
                {c.label}{c.enabled ? "" : " (soon)"}
              </button>
            ))}
          </div>
          {appraisalPhase === "idle" || appraisalPhase === "settled" ? (
            <button type="button" className="appraise-button" disabled={!canAppraise} onClick={requestQuote}>
              {appraisalUsed ? "Already appraised today" : `Appraise ${snapshot.itemName} — get scrying quote (free)`}
            </button>
          ) : null}
          {appraisalContext ? (
            <AppraisalContext.Provider value={appraisalContext}>
              <Renderer library={haggleLibrary} response={appraisalLang} isStreaming={false} onAction={() => {}} onError={() => {}} />
            </AppraisalContext.Provider>
          ) : null}
          {appraisalPhase === "quote" && appraisalQuote ? (
            <div className="appraisal-actions">
              <button type="button" className="appraise-button" disabled={!appraisalQuote.enabled || game.coins < appraisalQuote.scryingFeeCoins} onClick={settleAppraisal}>
                Confirm — pay {appraisalQuote.scryingFeeCoins} coins &amp; scry
              </button>
              <button type="button" onClick={() => { setAppraisalPhase("idle"); setAppraisalQuote(null); }}>
                Decline (free)
              </button>
            </div>
          ) : null}
          {appraisalError ? <p className="error-note">{appraisalError}</p> : null}
        </section>

        <details className="lang-proof">
          <summary>OpenUI Lang received for this turn</summary>
          <pre>{lang || "(waiting for model stream)"}</pre>
          {parseErrors.length ? <p>Parser notes: {parseErrors.map((e) => e.message || e.code).join("; ")}</p> : null}
        </details>
      </section>

      <footer className="actions">
        <button
          type="button"
          disabled={game.status !== "playing"}
          onClick={() => {
            S.nextDay(game);
            advance(game, "new-day", game.status === "playing" ? `Day ${game.day}. Prices reset. Patience restored.` : game.endReason);
          }}
        >
          End day
        </button>
        <button
          type="button"
          onClick={() => {
            setGame(S.newGame());
            setAppraisedKeys([]); setAppraisalPhase("idle"); setAppraisalQuote(null); setAppraisalReceipt(null);
            setSelectedId("sword");
            setVerdict("open");
            setMessage("Choose an item, then make me an offer, hero.");
            setTurn((t) => t + 1);
          }}
        >
          New game
        </button>
      </footer>
    </main>
  );
}
