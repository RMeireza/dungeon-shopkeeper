// Node tests for the defended-economy core. Run: node test.js
const S = require("./game.js");
let pass = 0, fail = 0;
function check(name, cond) { cond ? pass++ : (fail++, console.log("FAIL:", name)); }

// Margin floor: haggling can never push price below floor
let g = S.newGame();
for (const c of S.CATALOG) {
  let gg = S.newGame();
  for (let i = 0; i < 10; i++) S.haggle(gg, c.id, S.floorPrice(c)); // fair offers at floor
  const st = gg.items.find(i => i.id === c.id);
  check(c.id + " price >= floor " + S.floorPrice(c), st.price >= S.floorPrice(c));
}

// Greedy refusal: insulting offer -> firm price, patience drops
g = S.newGame();
let r = S.haggle(g, "sword", 5);
check("greedy verdict", r.verdict === "greedy");
check("greedy sets firm", g.items.find(i => i.id === "sword").firm === true);
check("greedy costs patience", g.patience === 2);
check("firm blocks further haggle", S.haggle(g, "sword", 90).verdict === "firm");

// Counter flow: fair offer gets counter below list, above floor
g = S.newGame();
r = S.haggle(g, "potion", 20);
check("counter below list", r.price < 30 && r.price >= S.floorPrice(S.CATALOG[0]));

// Hard budget: cannot buy beyond coins
g = S.newGame(); g.coins = 50;
check("budget blocks sword at 95", S.buy(g, "sword").ok === false);
check("coins untouched after blocked buy", g.coins === 50);

// Sell-out: stock depletes, then soldout
g = S.newGame(); g.coins = 10000;
check("buy sword 1", S.buy(g, "sword").ok);
check("buy sword 2", S.buy(g, "sword").ok);
const r3 = S.buy(g, "sword");
check("third sword sold out", !r3.ok && r3.reason === "soldout");
check("haggle soldout", S.haggle(g, "sword", 90).verdict === "soldout");
check("stash counts", g.stash.sword === 2);

// Persistence shape + next day restock keeps coins/stash
const g2 = S.newGame({ coins: g.coins, stash: g.stash, day: 2 });
check("restore coins/day", g2.coins === g.coins && g2.day === 2);
S.nextDay(g2);
check("next day restocks", g2.items.every(i => i.stock > 0) && g2.day === 3);
check("next day keeps stash", g2.stash.sword === 2);

// Offer chips: lowball can insult every item, fair never insults
for (const c of S.CATALOG) {
  let gl = S.newGame();
  const low = Math.max(1, Math.round(c.list * S.OFFER_RATIOS[0]));
  check(c.id + " lowball " + low + " is greedy", S.haggle(gl, c.id, low).verdict === "greedy");
  let gf = S.newGame();
  const fair = Math.max(1, Math.round(c.list * S.OFFER_RATIOS[1]));
  check(c.id + " fair " + fair + " not greedy", S.haggle(gf, c.id, fair).verdict !== "greedy");
}

// Generated Gateway spec is present, complete, placeholders intact
const fs = require("fs");
const specSrc = fs.readFileSync(__dirname + "/demo/generated-spec.js", "utf8");
const spec = JSON.parse(specSrc.match(/window\.GENERATED_SPEC = (\{.*\});/)[1]);
for (const f of ["greeting","itemPitch","greedyLine","counterLine","acceptLine","soldOutLine","banner"])
  check("spec field " + f, typeof spec[f] === "string" && spec[f].length > 0 && spec[f].length <= 200);
check("spec itemPitch placeholders", spec.itemPitch.includes("{item}") && spec.itemPitch.includes("{price}"));
check("spec counterLine placeholder", spec.counterLine.includes("{price}"));
check("spec from free model", specSrc.includes("google/gemini-3.6-flash-free"));
const gw = fs.readFileSync(__dirname + "/gateway/generate_haggle.py", "utf8");
check("gateway default is free model", gw.includes('os.environ.get("THESYS_MODEL", "google/gemini-3.6-flash-free")'));

// Offer highlight regression: tapped chip (e.g. Near ask / Offer 51 on the
// 60-coin chest) must carry .selected + aria-pressed; red dashed = Lowball
// warning only, never the selection indicator. Both builds checked.
for (const f of ["index.html", "dungeon-shopkeeper-playtest.html"]) {
  const html = fs.readFileSync(__dirname + "/" + f, "utf8");
  check(f + " selected offer CSS is gold", html.includes(".offer.selected") && html.includes("box-shadow:0 0 0 2px #ffd166"));
  check(f + " risky is dashed warning only", html.includes(".offer.risky { border-color:#ff6b6b; border-style:dashed; }"));
  check(f + " render marks selectedOffer", html.includes('selectedOffer === i ? " selected"') && html.includes('aria-pressed'));
  check(f + " tap sets selectedOffer from chip index", html.includes('selectedOffer = parseInt(el.getAttribute("data-offer-index"), 10)'));
  check(f + " switching item clears offer highlight", html.includes("if (selected !== id) selectedOffer = null;"));
}

// Win goal: survival kit in 3 days, score, lose states
let gwin = S.newGame();
check("goal is 3 days", S.GOAL_DAYS === 3);
check("rebalanced purse is 120", S.START_COINS === 120 && gwin.coins === 120);
check("kit floor cost fits purse", S.goalProgress(gwin).missingFloorCost === 82);
check("kit list cost 147 cannot fit 120 purse (haggling required)", Object.keys(S.GOAL_KIT)
  .reduce((n,id)=>n+S.CATALOG.find(c=>c.id===id).list,0) === 147 && 147 > S.START_COINS);
for (const id of ["sword","potion","slime"]) {
  for (let i=0;i<3;i++) { const st=gwin.items.find(x=>x.id===id);
    S.haggle(gwin,id,Math.round(st.price*S.OFFER_RATIOS[1])); }
  check("winning path buys " + id, S.buy(gwin,id).ok);
}
check("kit complete wins", gwin.status === "won" && S.goalProgress(gwin).complete);
check("fair path 62+18+13=93 leaves 27 (comfortable)", gwin.coins === 27);
check("win score breakdown 27+147+50=224", S.score(gwin).total === 224);
check("ended run blocks buy/haggle", !S.buy(gwin,"chest").ok && S.haggle(gwin,"chest",36).verdict === "ended");

// Cautious play also wins at 120: Near ask x3 per item = 76+24+19=119.
let gnear = S.newGame(); const nearPrices = [];
for (const id of ["sword","potion","slime"]) {
  for (let i=0;i<3;i++) { const st=gnear.items.find(x=>x.id===id);
    S.haggle(gnear,id,Math.round(st.price*S.OFFER_RATIOS[2])); }
  nearPrices.push(gnear.items.find(x=>x.id===id).price); S.buy(gnear,id);
}
check("near-ask path 76+24+19=119 wins with 1 left",
  nearPrices.join("+") === "76+24+19" && gnear.coins === 1 && gnear.status === "won");
// No haggling cannot win: sword 95 + potion 30 = 125 > 120 purse.
let gno = S.newGame(); S.buy(gno,"sword");
check("no-haggle kit blocked by purse", !S.buy(gno,"potion").ok && gno.coins === 25);
let gl = S.newGame(); S.buy(gl,"sword"); S.buy(gl,"slime"); // 95+22, 3 left, potion floor 15
check("overspend early-loses", gl.status === "lost" && gl.endReason.includes("Not enough coins"));
let gd = S.newGame(); S.nextDay(gd); S.nextDay(gd);
check("day 3 still playing", gd.day === 3 && gd.status === "playing");
S.nextDay(gd);
check("sleeping after day 3 loses", gd.day === 3 && gd.status === "lost");
let gp = S.newGame(); gp.patience = 0;
check("zero patience closes shop", S.haggle(gp,"potion",18).verdict === "closed" && !S.buy(gp,"potion").ok);
S.nextDay(gp);
check("sleep reopens shop", gp.patience === 3 && S.buy(gp,"slime").ok);
const gr = S.newGame({coins:7,stash:{sword:1,potion:1,slime:1},day:1,status:"won",endReason:"x"});
check("restore won run", gr.status === "won" && S.score(gr).total === 7+147+S.WIN_BONUS);

// Goal UI present in both builds
for (const f of ["index.html", "dungeon-shopkeeper-playtest.html"]) {
  const html = fs.readFileSync(__dirname + "/" + f, "utf8");
  check(f + " explains win goal", html.includes("GOAL: SURVIVE THE DUNGEON") && html.includes("before the dungeon opens after"));
  check(f + " explains score", html.includes("Score = coins left + stash list value. Win bonus +50."));
  check(f + " goal card shows 120 purse vs 147 list", html.includes("<b>120 coins</b>") && html.includes("list prices total 147"));
  check(f + " keeps chest a mystery", html.includes("The Mystery Chest just sits there, unopened.") && !html.includes("NOT required"));
  check(f + " has win/lose end panel", html.includes('id="end"') && html.includes('"YOU WIN"') && html.includes('"GAME OVER"'));
  check(f + " has play again", html.includes('id="again"') && html.includes("Play again"));
  check(f + " goal save version", html.includes("saved.version !== 4"));
}


// Route balance: exactly three viable win-route families fit the purse.
// Enumerate every offer-chip purchase plan (sequences up to 3 taps per
// purchased item; a lowball ends that item's haggling at list, FIRM).
// Multi-day price resets cannot beat these per-item minima, and haggling
// unpurchased items cannot change a plan's total, so this covers routes.
function itemPaths(id) {
  const out = [];
  (function rec(seq) {
    const gg = S.newGame(); let low = false;
    for (const i of seq) {
      const st = gg.items.find(x => x.id === id);
      const r = S.haggle(gg, id, Math.max(1, Math.round(st.price * S.OFFER_RATIOS[i])));
      if (r.verdict === "greedy") low = true;
    }
    out.push({ seq: seq.join(""), price: gg.items.find(x => x.id === id).price, low });
    if (!low && seq.length < 3) for (let i = 0; i < 3; i++) rec([...seq, i]);
  })([]);
  return out;
}
const routeFamilies = {}, routeMin = {};
let extraChestWins = 0;
function enumeratePlans(ids, isExtraChestPlan) {
  (function rec(idx, total, low, chest) {
    if (idx === ids.length) {
      if (total > S.START_COINS) return;
      if (isExtraChestPlan) { extraChestWins++; return; }
      const fam = chest ? (low ? "chest+lowball" : "chest") : (low ? "lowball" : "honest");
      routeFamilies[fam] = (routeFamilies[fam] || 0) + 1;
      if (routeMin[fam] === undefined || total < routeMin[fam]) routeMin[fam] = total;
      return;
    }
    for (const path of itemPaths(ids[idx]))
      rec(idx + 1, total + path.price, low || path.low, chest || ids[idx] === "chest");
  })(0, 0, false, false);
}
enumeratePlans(["sword", "potion", "slime"], false);          // direct kit
enumeratePlans(["chest", "sword", "potion"], false);         // chest = slime substitute
enumeratePlans(["chest", "sword", "potion", "slime"], true); // kit + extra chest
check("exactly three win-route families",
  Object.keys(routeFamilies).sort().join(",") === "chest,honest,lowball");
check("honest route min 93", routeMin.honest === 93);
check("lowball route min 102", routeMin.lowball === 102);
check("chest route min 116", routeMin.chest === 116);
check("chest+lowball hybrid cannot win", !routeFamilies["chest+lowball"]);
check("kit+extra chest cannot win", extraChestWins === 0);
console.log("route families:", JSON.stringify(routeFamilies), "minima:", JSON.stringify(routeMin));

// Insult withdraws a discount already won (no lowball-locking)
let gi = S.newGame();
for (let i = 0; i < 2; i++) { const st = gi.items.find(x => x.id === "sword");
  S.haggle(gi, "sword", Math.round(st.price * S.OFFER_RATIOS[1])); }
check("sword discounted to 67 before insult", gi.items.find(x => x.id === "sword").price === 67);
let ri = S.haggle(gi, "sword", 5);
check("insult snaps price back to list 95 FIRM", ri.verdict === "greedy" && ri.price === 95 &&
  gi.items.find(x => x.id === "sword").firm === true);

// Special-case purchase handling
function fairBuy(gg, id) {
  for (let i = 0; i < 3; i++) { const st = gg.items.find(x => x.id === id);
    S.haggle(gg, id, Math.round(st.price * S.OFFER_RATIOS[1])); }
  return S.buy(gg, id);
}
let gc1 = S.newGame(); let rc1 = fairBuy(gc1, "chest");
check("special case A", rc1.ok && !rc1.triggered &&
  gc1.stash.chest === 1 && !gc1.stash.slime && gc1.secretBonus === 0);
let gc2 = S.newGame(); S.nextDay(gc2); let rc2 = fairBuy(gc2, "chest");
check("special case B",
  rc2.ok && rc2.triggered && gc2.stash.slime === 1 && !gc2.stash.chest &&
  gc2.secretBonus === 25 && gc2.chestTriggered === true);
check("special route completes kit, score 226",
  fairBuy(gc2, "sword").ok && fairBuy(gc2, "potion").ok &&
  gc2.status === "won" && gc2.coins === 4 && S.score(gc2).total === 226);
let gc3 = S.newGame(); S.nextDay(gc3); S.nextDay(gc3);
check("special case C", fairBuy(gc3, "chest").triggered === true);
gc3.coins = 500;
check("special case once only", !S.buy(gc3, "chest").triggered &&
  gc3.secretBonus === 25 && gc3.stash.chest === 1);
const gcRestore = S.newGame({ coins: 4, stash: { sword: 1, potion: 1, slime: 1 },
  day: 2, status: "won", secretBonus: 25, chestTriggered: true });
check("restore special-case state", gcRestore.secretBonus === 25 &&
  gcRestore.chestTriggered === true && S.score(gcRestore).total === 226);
// Lowball route exact: sword 62 + potion 18 + slime firm at list 22 = 102
let glow = S.newGame(); fairBuy(glow, "sword"); fairBuy(glow, "potion");
S.haggle(glow, "slime", 6);
check("lowball route wins 102, score 215", S.buy(glow, "slime").ok &&
  glow.status === "won" && glow.coins === 18 && S.score(glow).total === 215);
// Goal copy stays neutral
for (const f of ["index.html", "dungeon-shopkeeper-playtest.html"]) {
  const html = fs.readFileSync(__dirname + "/" + f, "utf8");
  check(f + " neutral goal copy",
    html.includes("The Mystery Chest just sits there, unopened.") &&
    !html.includes("Day 2 or 3") && !html.includes("buying the Mystery Chest"));
  check(f + " bonus shown in breakdown",
    html.includes('" secret bonus"') && html.includes("Chest opened! Slime Buddy hops out"));
  check(f + " goal line state update",
    html.includes('id="chest-line"') && html.includes("g.chestTriggered"));
  check(f + " save v4 persists state",
    html.includes("version: 4") && html.includes("chestTriggered: g.chestTriggered"));
}

// Haggle-limit note: every tap counts, max 4/item, switching counts, then firm
let gh = S.newGame();
let verdicts = [];
for (const offer of [57, 65, 43, 54]) verdicts.push(S.haggle(gh, "sword", offer).verdict);
check("switching offers counts toward limit", gh.items.find(i => i.id === "sword").haggles === 4);
check("4th haggle tap locks price firm", verdicts[3] === "refuse" &&
  gh.items.find(i => i.id === "sword").firm === true);
check("firm after 4 taps blocks more haggling", S.haggle(gh, "sword", 60).verdict === "firm");
for (const f of ["index.html", "dungeon-shopkeeper-playtest.html"]) {
  const html = fs.readFileSync(__dirname + "/" + f, "utf8");
  check(f + " goal card haggle rule note", html.includes(
    "Haggle rule: every offer tap counts as a haggle, max 4 per item. Switching offers still counts. After the 4th tap, the price is firm."));
  check(f + " panel haggle rule note", html.includes(
    "Every offer tap counts as a haggle (max 4 per item; switching offers still counts), then the price is firm. Haggles used: "));
}

// Synthesized WebAudio SFX: no assets, mute toggle persisted, autoplay-safe
// (context created/resumed only from sfx(), which only handlers call).
for (const f of ["index.html", "dungeon-shopkeeper-playtest.html"]) {
  const html = fs.readFileSync(__dirname + "/" + f, "utf8");
  check(f + " has sound toggle", html.includes('id="sound-toggle"') &&
    html.includes('aria-label="Mute sounds"') && html.includes("🔊 Sound on"));
  check(f + " mute choice persists", html.includes('localStorage.getItem("dungeon-shopkeeper-sound")') &&
    html.includes('localStorage.setItem("dungeon-shopkeeper-sound", soundOn ? "on" : "off")'));
  check(f + " WebAudio with webkit fallback", html.includes("window.AudioContext || window.webkitAudioContext"));
  check(f + " no audio assets", !/<audio|\.mp3|\.wav|\.ogg/i.test(html));
  check(f + " autoplay-safe context", html.includes("function ensureAudio()") &&
    html.includes('if (audioCtx.state === "suspended")') &&
    !html.includes("ensureAudio();\n  render"));
  for (const name of ["tap", "counter", "firm", "buy", "win", "lose"])
    check(f + " sfx pattern " + name, html.includes('name === "' + name + '"'));
  check(f + " tap/counter/firm wired", html.includes('sfx("tap")') &&
    html.includes('sfx("counter")') && html.includes('else sfx("firm")'));
  check(f + " buy/win/lose wired", html.includes('else if (r.ok) sfx("buy")') &&
    html.includes('if (g.status === "won") sfx("win")') &&
    html.includes('else if (g.status === "lost") sfx("lose")'));
  // Mocking wah-wah trombone on game over: filtered sawtooth, descending
  // semitones Bb3-A3-Ab3, long final G3 drooping to D3.
  check(f + " trombone wah synth", html.includes("function tromboneWah(") &&
    html.includes('osc.type = "sawtooth"') && html.includes('filter.type = "lowpass"'));
  check(f + " wah-wah descending notes", html.includes("tromboneWah(233.08, 0,") &&
    html.includes("tromboneWah(220.0, 0.27,") && html.includes("tromboneWah(207.65, 0.54,") &&
    html.includes("tromboneWah(196.0, 0.81, 0.72, 0.12, 146.83)"));
  check(f + " final-night lose also wah-wahs", html.includes(
    'if (g.status === "lost") sfx("lose"); else sfx("tap");'));
}

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
