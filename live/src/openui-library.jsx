import React, { createContext, useContext } from "react";
import {
  action,
  createLibrary,
  defineAction,
  defineComponent,
  useTriggerAction,
} from "@openuidev/react-lang";
import { z } from "zod/v4";

export const HaggleSnapshotContext = createContext(null);

// Authoritative appraisal state (quote / scrying / receipt) set by App from
// the server response. Appraisal components below read every number from
// this context; model props carry only labels and reaction text, so a model
// that emits numeric props cannot tamper with displayed cost or modifier.
export const AppraisalContext = createContext(null);

const fmtUsd = (n) =>
  n === null || n === undefined ? "cost pending" : `$${Number(n).toFixed(4).replace(/0+$/, "").replace(/\.$/, ".0")}`;
const fmtShift = (shift) => `${shift > 0 ? "+" : ""}${(shift * 100).toFixed(1)}% price shift`;

const makeOffer = defineAction({
  name: "MakeOffer",
  description: "Make one of the three deterministic offers. Argument is the offer index: 0 Lowball, 1 Fair offer, 2 Near ask.",
  params: z.object({ index: z.number().int().min(0).max(2) }),
});

const buyItem = defineAction({
  name: "BuyItem",
  description: "Buy the selected item at the authoritative current price.",
  params: z.object({}),
});

const KeeperLine = defineComponent({
  name: "KeeperLine",
  description: "The shopkeeper's spoken line for this haggle turn.",
  props: z.object({
    line: z.string().max(160),
    tone: z.enum(["welcoming", "dry", "pleased", "insulted", "firm", "closed"]).default("dry"),
  }),
  component: ({ props }) => (
    <p className={`keeper-line tone-${props.tone}`}>“{props.line}”</p>
  ),
});

const PriceBoard = defineComponent({
  name: "PriceBoard",
  description: "Authoritative price, stock, patience and purse display. Numbers come from game state, never from model props.",
  props: z.object({ note: z.string().max(90).default("") }),
  component: ({ props }) => {
    const s = useContext(HaggleSnapshotContext);
    if (!s) return null;
    return (
      <div className="price-board">
        <div>
          <span>{s.itemName}</span>
          <strong>{s.currentPrice} coins</strong>
          <small>list {s.listPrice}{s.firm ? " · FIRM" : ""}</small>
        </div>
        <div><span>Stock</span><strong>{s.stock}</strong><small>day {s.day} of 3</small></div>
        <div><span>Patience</span><strong>{"♥".repeat(s.patience)}{"♡".repeat(3 - s.patience)}</strong><small>{s.hagglesUsed} haggles used</small></div>
        <div><span>Purse</span><strong>{s.coins}</strong><small>coins left</small></div>
        {props.note ? <p className="price-note">{props.note}</p> : null}
      </div>
    );
  },
});

function offerButton(name, index, description) {
  return defineComponent({
    name,
    description,
    props: z.object({
      label: z.string().max(42),
      action: action(),
    }),
    component: ({ props }) => {
      const s = useContext(HaggleSnapshotContext);
      const triggerAction = useTriggerAction();
      if (!s) return null;
      const offer = s.offers[index];
      return (
        <button
          type="button"
          className={`offer-button offer-${index}`}
          disabled={!s.canHaggle}
          onClick={() =>
            triggerAction(props.label, undefined, {
              steps: [{ type: "custom_action", name: "MakeOffer", params: { index, turnId: s.turnId } }],
            })
          }
        >
          <strong>{offer.amount} coins</strong>
          <span>{props.label}</span>
          <small>{offer.label}{index === 0 ? " · risky" : ""}</small>
        </button>
      );
    },
  });
}

const LowballButton = offerButton("LowballButton", 0, "Risky lowball offer button. Must use @MakeOffer(0). Amount is authoritative game state.");
const FairOfferButton = offerButton("FairOfferButton", 1, "Fair offer button. Must use @MakeOffer(1). Amount is authoritative game state.");
const NearAskButton = offerButton("NearAskButton", 2, "Near-ask offer button. Must use @MakeOffer(2). Amount is authoritative game state.");

const BuyButton = defineComponent({
  name: "BuyButton",
  description: "Buy at the authoritative current price. Must use @BuyItem().",
  props: z.object({
    label: z.string().max(42),
    action: action(),
  }),
  component: ({ props }) => {
    const s = useContext(HaggleSnapshotContext);
    const triggerAction = useTriggerAction();
    if (!s) return null;
    return (
      <button
        type="button"
        className="buy-button"
        disabled={!s.canBuy}
        onClick={() =>
          triggerAction(props.label, undefined, {
            steps: [{ type: "custom_action", name: "BuyItem", params: { turnId: s.turnId } }],
          })
        }
      >
        {props.label} · {s.currentPrice} coins
      </button>
    );
  },
});

const MonidProvenanceChip = defineComponent({
  name: "MonidProvenanceChip",
  description: "Provenance chip for a Planar Appraiser quote or receipt: provider, endpoint, live/fallback badge. Values come from authoritative appraisal state, never model props.",
  props: z.object({ label: z.string().max(42).default("via Monid") }),
  component: ({ props }) => {
    const a = useContext(AppraisalContext);
    if (!a?.provider) return null;
    const live = a.status === "VERIFIED";
    const fallback = a.status === "FALLBACK";
    return (
      <span className={`monid-chip ${live ? "live" : fallback ? "fallback" : "quote"}`}>
        <span className="monid-dot" aria-hidden="true" />
        {props.label} · {a.provider} <code>{a.endpoint}</code>
        {live ? " · LIVE" : fallback ? " · FALLBACK" : " · QUOTE"}
        {a.latencyMs != null ? ` · ${(a.latencyMs / 1000).toFixed(1)}s` : ""}
      </span>
    );
  },
});

const CostPill = defineComponent({
  name: "CostPill",
  description: "Cost pill for appraisal: quoted/actual USD micro-cost and gold scrying fee, refunded state. Numbers come from authoritative appraisal state.",
  props: z.object({ label: z.string().max(42).default("Scrying fee") }),
  component: ({ props }) => {
    const a = useContext(AppraisalContext);
    if (!a) return null;
    const usd = a.actualCostUsd !== undefined && a.status ? a.actualCostUsd : a.quotedCostUsd;
    return (
      <span className="cost-pill">
        {props.label}: {fmtUsd(usd)} ·{" "}
        {a.feeRefunded ? <s>{a.scryingFeeCoins} coins</s> : `${a.scryingFeeCoins} coins`}
        {a.feeRefunded ? " refunded" : ""}
      </span>
    );
  },
});

const ScryingQuoteCard = defineComponent({
  name: "ScryingQuoteCard",
  description: "Phase 1 Planar Appraiser quote card. Shows provider, endpoint, estimated USD cost and scrying fee from authoritative quote state before the player confirms. Model supplies only the heading/reaction text.",
  props: z.object({
    title: z.string().max(60).default("Planar Appraiser"),
    reaction: z.string().max(160).default(""),
    children: z.array(z.union([MonidProvenanceChip.ref, CostPill.ref])).default([]),
  }),
  component: ({ props, renderNode }) => {
    const a = useContext(AppraisalContext);
    if (!a || a.phase !== "QUOTE") return null;
    return (
      <section className="appraisal-card quote-card">
        <h3>🔮 {props.title}</h3>
        {props.reaction ? <p className="keeper-line">“{props.reaction}”</p> : null}
        <p>{a.rumor} — appraise before you haggle. Price can shift at most ±{a.maxShiftPct}%.</p>
        <div className="appraisal-chips">{renderNode(props.children)}</div>
        <p className="appraisal-note">
          Estimated {fmtUsd(a.quotedCostUsd)} per appraisal (hard cap {fmtUsd(a.priceCapUsd)}),{" "}
          {a.scryingFeeCoins} coin scrying fee. Quoting is free; declining costs nothing.
        </p>
      </section>
    );
  },
});

const ScryingState = defineComponent({
  name: "ScryingState",
  description: "Async scrying-in-progress state while a Monid run settles (observed 4-7 seconds). Provider and quoted cost come from authoritative state.",
  props: z.object({ label: z.string().max(60).default("Scrying the planes…") }),
  component: ({ props }) => {
    const a = useContext(AppraisalContext);
    if (!a || a.phase !== "SCRYING") return null;
    return (
      <section className="appraisal-card scrying-card" aria-live="polite">
        <h3><span className="scrying-orb" aria-hidden="true">🔮</span> {props.label}</h3>
        <p>Asking {a.provider} <code>{a.endpoint}</code> — quoted {fmtUsd(a.quotedCostUsd)}. This takes a few seconds; the haggle waits.</p>
      </section>
    );
  },
});

const AppraisalReceiptCard = defineComponent({
  name: "AppraisalReceiptCard",
  description: "Phase 2 settled appraisal receipt: verified signal or honest fallback, provider, actual/reported cost or cost pending, latency, modifier applied, fee refund state. All numbers from authoritative receipt state; model supplies only heading/reaction.",
  props: z.object({
    title: z.string().max(60).default("Appraisal receipt"),
    reaction: z.string().max(160).default(""),
    children: z.array(z.union([MonidProvenanceChip.ref, CostPill.ref])).default([]),
  }),
  component: ({ props, renderNode }) => {
    const a = useContext(AppraisalContext);
    if (!a || a.phase !== "SETTLED") return null;
    const verified = a.status === "VERIFIED";
    return (
      <section className={`appraisal-card receipt-card ${verified ? "verified" : "fallback"}`}>
        <h3>{verified ? "✓" : "⚠"} {props.title} — {verified ? "Verified" : "Fallback: Planar Static"}</h3>
        {props.reaction ? <p className="keeper-line">“{props.reaction}”</p> : null}
        <p>{a.summary}</p>
        <div className="appraisal-chips">{renderNode(props.children)}</div>
        <p className="appraisal-note">
          {verified
            ? `${fmtShift(a.shift)} applied by deterministic game rules (cap ±15%). Fee ${a.scryingFeeCoins} coins paid.`
            : `No modifier. Scrying fee refunded${a.fallbackReason ? ` (${a.fallbackReason})` : ""}.`}
          {" "}Actual cost: {fmtUsd(a.actualCostUsd)}{a.costNote ? ` — ${a.costNote}` : ""}.
        </p>
      </section>
    );
  },
});

const HagglePanel = defineComponent({
  name: "HagglePanel",
  description: "Root live haggle screen. Arrange one KeeperLine, one PriceBoard, the available offer buttons, and BuyButton when buying is available.",
  props: z.object({
    title: z.string().max(60),
    mood: z.enum(["welcoming", "dry", "pleased", "insulted", "firm", "closed"]).default("dry"),
    children: z.array(
      z.union([
        KeeperLine.ref,
        PriceBoard.ref,
        LowballButton.ref,
        FairOfferButton.ref,
        NearAskButton.ref,
        BuyButton.ref,
        MonidProvenanceChip.ref,
        CostPill.ref,
        ScryingQuoteCard.ref,
        ScryingState.ref,
        AppraisalReceiptCard.ref,
      ]),
    ),
  }),
  component: ({ props, renderNode }) => (
    <section className={`haggle-panel mood-${props.mood}`}>
      <h2>{props.title}</h2>
      <div className="haggle-children">{renderNode(props.children)}</div>
    </section>
  ),
});

export const haggleLibrary = createLibrary({
  root: "HagglePanel",
  components: [HagglePanel, KeeperLine, PriceBoard, LowballButton, FairOfferButton, NearAskButton, BuyButton, MonidProvenanceChip, CostPill, ScryingQuoteCard, ScryingState, AppraisalReceiptCard],
  actions: [makeOffer, buyItem],
});
