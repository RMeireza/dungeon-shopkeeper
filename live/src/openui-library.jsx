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
  components: [HagglePanel, KeeperLine, PriceBoard, LowballButton, FairOfferButton, NearAskButton, BuyButton],
  actions: [makeOffer, buyItem],
});
