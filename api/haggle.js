import { generateSystemPrompt } from "@openuidev/lang-core";
import spec from "./openui.spec.json" with { type: "json" };
import { buildUserPrompt, sanitizeSnapshot } from "../live/src/haggle-state.js";

export const DEFAULT_MODEL = "google/gemini-3.6-flash-free";

const EXAMPLE = [
  "root = HagglePanel(\"The Reaper considers\", \"dry\", [line, board, lowball, fair, near, buy])",
  "line = KeeperLine(\"A fine blade. Make an offer worthy of the grave.\", \"dry\")",
  "board = PriceBoard(\"The numbers are carved in bone.\")",
  "lowball = LowballButton(\"Risk an insult\", @MakeOffer(0))",
  "fair = FairOfferButton(\"Offer fairly\", @MakeOffer(1))",
  "near = NearAskButton(\"Come close\", @MakeOffer(2))",
  "buy = BuyButton(\"Buy it now\", @BuyItem())",
].join("\n");

export function buildGatewayRequest(rawSnapshot, model = DEFAULT_MODEL) {
  const snapshot = sanitizeSnapshot(rawSnapshot);
  const system = generateSystemPrompt({
    cloud: true,
    library: spec,
    promptOptions: {
      preamble:
        "You render one live haggle screen for Dungeon Shopkeeper, a pixel-art shop game run by a dry-humored grim-reaper shopkeeper. Deterministic game code is the only source of truth for prices, stock, patience, coins, verdicts, and buy eligibility.",
      additionalRules: [
        "Output OpenUI Lang only, starting with root = HagglePanel(...).",
        "Include exactly one KeeperLine and exactly one PriceBoard.",
        "When haggling is available, include LowballButton with @MakeOffer(0), FairOfferButton with @MakeOffer(1), and NearAskButton with @MakeOffer(2), exactly once each.",
        "When buying is available, include BuyButton with @BuyItem() exactly once. Otherwise omit BuyButton.",
        "Never put a price, stock count, patience count, coin balance, or offer amount in model-written text. Button labels must contain no digits. Components display authoritative numbers.",
        "Reflect the deterministic verdict and message; do not change the outcome or promise a discount.",
        "Never include MonidProvenanceChip, CostPill, ScryingQuoteCard, ScryingState, or AppraisalReceiptCard in the haggle screen; Planar Appraiser cards are rendered separately from authoritative server receipts.",
      ],
      examples: [EXAMPLE],
    },
  });
  return {
    model,
    stream: true,
    temperature: 0.7,
    messages: [
      { role: "system", content: system },
      { role: "user", content: buildUserPrompt(snapshot) },
    ],
  };
}

export function extractDeltaText(sseChunk, state = { buffer: "" }) {
  state.buffer += sseChunk;
  const lines = state.buffer.split("\n");
  state.buffer = lines.pop() ?? "";
  let text = "";
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const data = trimmed.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const json = JSON.parse(data);
      if (json.error) state.error = json.error.message || "OpenUI Gateway stream error";
      text += json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content ?? "";
    } catch {
      // Ignore keep-alive / partial provider lines; final component validation
      // on the client decides whether the rendered screen is usable.
    }
  }
  return text;
}

export function createLangUnwrapper() {
  let buffer = "";
  let headerDone = false;
  let ended = false;
  return {
    push(chunk) {
      if (ended) return "";
      buffer += chunk;
      if (!headerDone) {
        const fence = buffer.indexOf("```openui-lang");
        if (fence >= 0) {
          const newline = buffer.indexOf("\n", fence);
          if (newline < 0) return "";
          buffer = buffer.slice(newline + 1);
          headerDone = true;
        } else if (/^\s*root\s*=/.test(buffer)) {
          headerDone = true;
        } else if (buffer.length < 120 && !buffer.includes("\nroot")) {
          return "";
        } else {
          headerDone = true;
        }
      }
      const fence = buffer.indexOf("\n```");
      if (fence >= 0) {
        const out = buffer.slice(0, fence);
        buffer = "";
        ended = true;
        return out;
      }
      // Hold a tail back so a split closing fence / end marker is not leaked.
      const hold = 48;
      if (buffer.length <= hold) return "";
      const out = buffer.slice(0, -hold);
      buffer = buffer.slice(-hold);
      return out;
    },
    flush() {
      if (ended) return "";
      let out = buffer;
      buffer = "";
      if (!headerDone) {
        const fence = out.indexOf("```openui-lang");
        if (fence >= 0) {
          const newline = out.indexOf("\n", fence);
          out = newline >= 0 ? out.slice(newline + 1) : "";
        }
      }
      return out.replace(/\n```[\s\S]*$/, "").replace(/]]>openui:end\s*$/, "");
    },
  };
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16_384) throw new Error("Request too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "Method not allowed" }));
    return;
  }
  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) {
    res.statusCode = 503;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "THESYS_API_KEY is not configured on the server" }));
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    res.statusCode = 400;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: "Invalid JSON body" }));
    return;
  }

  const upstream = await fetch("https://api.thesys.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(buildGatewayRequest(body.snapshot, process.env.THESYS_MODEL || DEFAULT_MODEL)),
  });

  if (!upstream.ok || !upstream.body) {
    res.statusCode = 502;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: `OpenUI Gateway returned ${upstream.status}` }));
    return;
  }

  const reader = upstream.body.getReader();
  const decoder = new TextDecoder();
  const state = { buffer: "" };
  const unwrapper = createLangUnwrapper();
  let pending = "";
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    res.statusCode = 200;
    res.setHeader("content-type", "text/plain; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    if (pending) res.write(pending);
    pending = "";
  };

  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    const text = unwrapper.push(extractDeltaText(decoder.decode(value, { stream: true }), state));
    if (state.error && !started && !pending && !text) {
      res.statusCode = 502;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ error: state.error }));
      return;
    }
    if (text) {
      if (started) res.write(text);
      else {
        pending += text;
        start();
      }
    }
  }
  const tail = unwrapper.push(extractDeltaText(decoder.decode() + "\n", state)) + unwrapper.flush();
  if (!started && (state.error || (!pending && !tail))) {
    res.statusCode = 502;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ error: state.error || "OpenUI Gateway returned no OpenUI Lang" }));
    return;
  }
  if (tail && started) res.write(tail);
  else if (tail) pending += tail;
  start();
  res.end();
}
