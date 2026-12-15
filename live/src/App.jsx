import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import "../../game.js";
import { HaggleSnapshotContext, haggleLibrary } from "./openui-library.jsx";
import { langHasRequiredComponents, sanitizeSnapshot, validateHaggleAction } from "./haggle-state.js";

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
