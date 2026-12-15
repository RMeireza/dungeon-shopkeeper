export const ITEM_IDS = ["potion", "sword", "chest", "slime"];
export const OFFER_LABELS = ["Lowball", "Fair offer", "Near ask"];

const cleanText = (value, max = 180) =>
  String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const cleanInt = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

export function sanitizeSnapshot(input = {}) {
  const itemId = ITEM_IDS.includes(input.itemId) ? input.itemId : "sword";
  const offers = OFFER_LABELS.map((label, index) => ({
    index,
    label,
    amount: cleanInt(input.offers?.[index]?.amount, 1, 999, 1),
  }));
  const status = ["playing", "won", "lost"].includes(input.status) ? input.status : "playing";
  const stock = cleanInt(input.stock, 0, 99, 0);
  const patience = cleanInt(input.patience, 0, 3, 0);
  const currentPrice = cleanInt(input.currentPrice, 1, 999, 1);
  const coins = cleanInt(input.coins, 0, 9999, 0);
  const firm = Boolean(input.firm);
  return {
    turnId: cleanText(input.turnId, 80) || "turn-0",
    itemId,
    itemName: cleanText(input.itemName, 60) || itemId,
    blurb: cleanText(input.blurb, 160),
    listPrice: cleanInt(input.listPrice, 1, 999, currentPrice),
    currentPrice,
    stock,
    coins,
    patience,
    day: cleanInt(input.day, 1, 3, 1),
    hagglesUsed: cleanInt(input.hagglesUsed, 0, 99, 0),
    firm,
    status,
    verdict: cleanText(input.verdict, 40) || "open",
    message: cleanText(input.message, 220),
    offers,
    canHaggle: status === "playing" && stock > 0 && patience > 0 && !firm,
    canBuy: status === "playing" && stock > 0 && patience > 0 && currentPrice <= coins,
  };
}

export function buildUserPrompt(rawSnapshot) {
  const s = sanitizeSnapshot(rawSnapshot);
  const required = [
    "HagglePanel as root",
    "exactly one KeeperLine",
    "exactly one PriceBoard",
    ...(s.canHaggle
      ? ["exactly one LowballButton with @MakeOffer(0)", "exactly one FairOfferButton with @MakeOffer(1)", "exactly one NearAskButton with @MakeOffer(2)"]
      : ["no offer buttons, because haggling is unavailable"]),
    ...(s.canBuy ? ["exactly one BuyButton with @BuyItem()"] : ["no BuyButton, because buying is unavailable"]),
  ];
  return [
    "Render the live haggle screen for this exact deterministic game state.",
    JSON.stringify(s, null, 2),
    `Required composition: ${required.join("; ")}.`,
    "You choose the panel title, keeper line, mood, ordering, and button labels.",
    "Do not invent or restate a different price, stock, patience, coin balance, or offer amount in your text. Button labels must contain no digits. The registered components display the authoritative numbers themselves.",
    "Keep the keeper line under 140 characters, in character as a dry-humored grim-reaper shopkeeper. Reflect the verdict and message without changing their meaning.",
    "Output OpenUI Lang only.",
  ].join("\n\n");
}

export function validateHaggleAction(event, rawSnapshot) {
  const s = sanitizeSnapshot(rawSnapshot);
  if (!event || typeof event.type !== "string") return { ok: false, reason: "malformed" };
  if (event.params?.turnId !== s.turnId) return { ok: false, reason: "stale-turn" };
  if (event.type === "MakeOffer") {
    const index = event.params?.index;
    if (!s.canHaggle || !Number.isInteger(index) || index < 0 || index > 2) {
      return { ok: false, reason: "offer-unavailable" };
    }
    return { ok: true, kind: "offer", index, amount: s.offers[index].amount };
  }
  if (event.type === "BuyItem") {
    if (!s.canBuy) return { ok: false, reason: "buy-unavailable" };
    return { ok: true, kind: "buy", amount: s.currentPrice };
  }
  return { ok: false, reason: "unknown-action" };
}

export function langHasRequiredComponents(lang, rawSnapshot) {
  const s = sanitizeSnapshot(rawSnapshot);
  const text = String(lang ?? "");
  const count = (name) => (text.match(new RegExp(`\\b${name}\\s*\\(`, "g")) || []).length;
  if (!/^\s*root\s*=\s*HagglePanel\s*\(/m.test(text)) return false;
  if (count("KeeperLine") !== 1 || count("PriceBoard") !== 1) return false;
  const offerCounts = [count("LowballButton"), count("FairOfferButton"), count("NearAskButton")];
  if (s.canHaggle ? offerCounts.some((n) => n !== 1) : offerCounts.some((n) => n !== 0)) return false;
  if (count("BuyButton") !== (s.canBuy ? 1 : 0)) return false;
  return true;
}
