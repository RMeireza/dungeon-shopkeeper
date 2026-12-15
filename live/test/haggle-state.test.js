import test from "node:test";
import assert from "node:assert/strict";
import {
  buildUserPrompt,
  langHasRequiredComponents,
  sanitizeSnapshot,
  validateHaggleAction,
} from "../src/haggle-state.js";
import { buildGatewayRequest, createLangUnwrapper, extractDeltaText } from "../../api/haggle.js";

const snapshot = sanitizeSnapshot({
  turnId: "turn-7",
  itemId: "sword",
  itemName: "Reaper Sword",
  currentPrice: 95,
  listPrice: 95,
  stock: 2,
  coins: 120,
  patience: 3,
  offers: [{ amount: 24 }, { amount: 57 }, { amount: 81 }],
});

const validLang = `
root = HagglePanel("The Reaper considers", "dry", [line, board, low, fair, near, buy])
line = KeeperLine("Make an offer.", "dry")
board = PriceBoard("Carved in bone.")
low = LowballButton("Risk it", @MakeOffer(0))
fair = FairOfferButton("Fair", @MakeOffer(1))
near = NearAskButton("Close", @MakeOffer(2))
buy = BuyButton("Buy", @BuyItem())
`;

test("snapshot derives availability from deterministic state", () => {
  assert.equal(snapshot.canHaggle, true);
  assert.equal(snapshot.canBuy, true);
  assert.equal(sanitizeSnapshot({ ...snapshot, firm: true }).canHaggle, false);
  assert.equal(sanitizeSnapshot({ ...snapshot, coins: 10 }).canBuy, false);
  assert.equal(sanitizeSnapshot({ ...snapshot, stock: 0 }).canBuy, false);
});

test("prompt requires live components and forbids model-owned numbers", () => {
  const prompt = buildUserPrompt(snapshot);
  assert.match(prompt, /LowballButton with @MakeOffer\(0\)/);
  assert.match(prompt, /Do not invent or restate a different price/);
});

test("actions are turn-bound and amounts come from snapshot", () => {
  assert.deepEqual(
    validateHaggleAction({ type: "MakeOffer", params: { index: 1, turnId: "turn-7" } }, snapshot),
    { ok: true, kind: "offer", index: 1, amount: 57 },
  );
  assert.equal(
    validateHaggleAction({ type: "MakeOffer", params: { index: 1, turnId: "turn-6" } }, snapshot).ok,
    false,
  );
  assert.equal(
    validateHaggleAction({ type: "MakeOffer", params: { index: 99, turnId: "turn-7" } }, snapshot).ok,
    false,
  );
  assert.deepEqual(
    validateHaggleAction({ type: "BuyItem", params: { turnId: "turn-7" } }, snapshot),
    { ok: true, kind: "buy", amount: 95 },
  );
});

test("required component validation rejects missing or duplicate controls", () => {
  assert.equal(langHasRequiredComponents(validLang, snapshot), true);
  assert.equal(langHasRequiredComponents(validLang.replace("buy = BuyButton", "buy = KeeperLine"), snapshot), false);
  assert.equal(langHasRequiredComponents(`${validLang}\nextra = BuyButton("Again", @BuyItem())`, snapshot), false);
});

test("gateway request uses cloud OpenUI prompt and free model by default", () => {
  const request = buildGatewayRequest(snapshot);
  assert.equal(request.model, "google/gemini-3.6-flash-free");
  assert.equal(request.stream, true);
  assert.match(request.messages[0].content, /openui:config/);
  assert.match(request.messages[0].content, /HagglePanel/);
  assert.match(request.messages[1].content, /Reaper Sword/);
  const config = JSON.parse(request.messages[0].content.split("\n").at(-1));
  assert.equal(typeof config.systemPromptOptions.examples[0], "string");
});

test("SSE delta extraction handles split chunks", () => {
  const state = { buffer: "" };
  const first = extractDeltaText('data: {"choices":[{"delta":{"content":"root = Haggle', state);
  const second = extractDeltaText('Panel()"}}]}\n\ndata: [DONE]\n', state);
  assert.equal(first + second, "root = HagglePanel()");
  const errorState = { buffer: "" };
  assert.equal(extractDeltaText('data: {"error":{"message":"bad config"}}\n', errorState), "");
  assert.equal(errorState.error, "bad config");
});

test("gateway wrapper and code fence are stripped while streaming", () => {
  const unwrap = createLangUnwrapper();
  const wrapped = "]]>openui:content?thesys=true\n```openui-lang\nroot = HagglePanel(\"Grim\", \"dry\", [])\n```\n]]>openui:end";
  let out = "";
  for (let i = 0; i < wrapped.length; i += 7) out += unwrap.push(wrapped.slice(i, i + 7));
  out += unwrap.flush();
  assert.equal(out, "root = HagglePanel(\"Grim\", \"dry\", [])");
});
