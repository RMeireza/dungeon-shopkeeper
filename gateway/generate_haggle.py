#!/usr/bin/env python3
"""Thesys OpenUI Gateway wrap for Dungeon Shopkeeper.

One short chat/completions call to api.thesys.dev (OpenAI-compatible)
asking for a compact haggle-screen dialogue spec. Output:
demo/haggle-spec.json (raw + parsed) and demo/generated-spec.js
(window.GENERATED_SPEC, loadable from file://). On any failure writes
demo/gateway-result.json with the exact error and exits non-zero; the
game keeps its static fallback either way.

Auth: your own Thesys API key in the THESYS_API_KEY environment variable.
The key is never written to disk or printed.

Usage:
    THESYS_API_KEY=your-key python3 gateway/generate_haggle.py
    THESYS_MODEL=<model>  # optional override
"""
import json, os, re, sys, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEMO = os.path.join(ROOT, "demo")
# Default: free Gateway model (OpenUI docs default), verified 2026-12-13:
# generation ok at zero balance, no credits/BYOK needed. Paid c1 models
# return 429 on zero balance. Override with THESYS_MODEL.
MODEL = os.environ.get("THESYS_MODEL", "google/gemini-3.6-flash-free")

PROMPT = (
    "You are generating the dialogue spec for a tap-and-click haggling game, "
    "'Dungeon Shopkeeper'. The shopkeeper is a grim reaper who defends his "
    "margin: greedy offers make the price firm, fair offers get a counter, "
    "the player's purse is a hard budget. Items: Healing Potion 30 coins, "
    "Reaper Sword 95, Mystery Chest 60, Slime Buddy 22.\n"
    "Reply with ONLY a compact JSON object, no markdown, with exactly these "
    "string fields, each under 140 characters, witty and in character:\n"
    '{"greeting": "...", "itemPitch": "... (use {item} and {price} placeholders)", '
    '"greedyLine": "...", "counterLine": "... (use {price} placeholder)", '
    '"acceptLine": "...", "soldOutLine": "...", "banner": "short screen title tagline"}'
)


def main():
    api_key = os.environ.get("THESYS_API_KEY", "").strip()
    if not api_key:
        print("Set THESYS_API_KEY in the environment first.", file=sys.stderr)
        return 2
    os.makedirs(DEMO, exist_ok=True)
    body = json.dumps({
        "model": MODEL,
        "messages": [{"role": "user", "content": PROMPT}],
        "max_tokens": 500,
        "temperature": 0.7,
    }).encode()
    req = urllib.request.Request(
        "https://api.thesys.dev/v1/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": "Bearer " + api_key,
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=90) as r:
            data = json.loads(r.read().decode("utf-8", "replace"))
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:2000]
        result = {"status": "error", "model": MODEL, "http_status": e.code, "error": detail}
        json.dump(result, open(os.path.join(DEMO, "gateway-result.json"), "w"), indent=2)
        print(json.dumps(result))
        return 1
    except Exception as e:  # network, parse
        result = {"status": "error", "model": MODEL, "error": f"{type(e).__name__}: {e}"}
        json.dump(result, open(os.path.join(DEMO, "gateway-result.json"), "w"), indent=2)
        print(json.dumps(result))
        return 1

    content = ""
    try:
        content = data["choices"][0]["message"]["content"]
    except Exception:
        pass
    spec = None
    m = re.search(r"\{.*\}", content, re.S)
    if m:
        try:
            spec = json.loads(m.group(0))
        except Exception:
            spec = None
    out = {"status": "ok" if spec else "unparsed", "model": MODEL,
           "usage": data.get("usage"), "spec": spec, "raw_content": content[:4000]}
    json.dump(out, open(os.path.join(DEMO, "haggle-spec.json"), "w"), indent=2)
    if spec:
        with open(os.path.join(DEMO, "generated-spec.js"), "w") as f:
            f.write("// Generated via Thesys OpenUI Gateway (" + MODEL + "). Static fallback lives in index.html.\n")
            f.write("window.GENERATED_SPEC = " + json.dumps(spec) + ";\n")
    print(json.dumps({"status": out["status"], "model": MODEL, "usage": data.get("usage"),
                      "spec_fields": sorted(spec.keys()) if spec else []}))
    return 0 if spec else 2


if __name__ == "__main__":
    sys.exit(main())
