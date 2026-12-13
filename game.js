// Dungeon Shopkeeper — defended-economy haggling core.
// Pure logic, no DOM. Works in browser (window.ShopGame) and Node (module.exports).
(function (root) {
  "use strict";

  var CATALOG = [
    { id: "potion", name: "Healing Potion", sprite: "sprites/potion.png", cost: 12, list: 30, stock: 5, blurb: "Restores 50 HP. No refunds if you die anyway." },
    { id: "sword",  name: "Reaper Sword",   sprite: "sprites/sword.png",  cost: 45, list: 95, stock: 2, blurb: "Harvests souls. And discounts, apparently." },
    { id: "chest",  name: "Mystery Chest",  sprite: "sprites/chest.png",  cost: 25, list: 60, stock: 3, blurb: "Could be gold. Could be teeth. No shaking." },
    { id: "slime",  name: "Slime Buddy",    sprite: "sprites/slime.png",  cost: 8,  list: 22, stock: 4, blurb: "Loyal. Squishy. Eats your leftovers." }
  ];
  var MARGIN = 0.25;        // shopkeeper never sells below cost * (1 + MARGIN)
  var GREEDY_RATIO = 0.7;   // offering under 70% of the floor is an insult
  var MAX_HAGGLES = 3;      // per item, per visit
  var START_COINS = 120;    // hard budget (rebalanced Dec 14: 100 was too tight)
  // Offer chips as ratios of current price. Lowball must actually be able to
  // insult (below floor*GREEDY_RATIO for every item) or the greedy refusal
  // is unreachable in the UI; fair must never insult. Tested in test.js.
  var OFFER_RATIOS = [0.25, 0.6, 0.85];
  var OFFER_LABELS = ["Lowball", "Fair offer", "Near ask"];
  // Win goal: assemble the survival kit before the dungeon opens after
  // Day 3. Floors total 57 + 15 + 10 = 82. Purse is 120: list prices
  // total 147 and cannot fit, so haggling is required (150 was rejected:
  // the kit would fit at list with no haggling).
  //
  // Route balance is enumerated in test.js over offer-chip purchase plans.
  // Three viable strategy families fit the 120 purse; hybrids and
  // no-haggle plans do not. Multi-day price resets do not beat the minima.
  var GOAL_DAYS = 3;
  var GOAL_KIT = { sword: 1, potion: 1, slime: 1 };
  var WIN_BONUS = 50;
  var CHEST_SECRET_BONUS = 25;

  function floorPrice(item) { return Math.ceil(item.cost * (1 + MARGIN)); }

  function newGame(saved) {
    var g = {
      coins: START_COINS,
      stash: {},            // itemId -> count owned
      patience: 3,          // shopkeeper patience hearts
      day: 1,
      status: "playing",    // playing | won | lost
      endReason: "",
      secretBonus: 0,
      chestTriggered: false,
      items: CATALOG.map(function (c) {
        return { id: c.id, stock: c.stock, price: c.list, haggles: 0, firm: false };
      }),
      log: []
    };
    if (saved) {
      if (typeof saved.coins === "number") g.coins = saved.coins;
      if (saved.stash) g.stash = saved.stash;
      if (typeof saved.day === "number") g.day = Math.min(GOAL_DAYS, Math.max(1, saved.day));
      if (saved.status === "won" || saved.status === "lost") g.status = saved.status;
      if (typeof saved.endReason === "string") g.endReason = saved.endReason;
      if (typeof saved.secretBonus === "number") g.secretBonus = saved.secretBonus;
      if (saved.chestTriggered) g.chestTriggered = true;
    }
    return g;
  }

  function catalogOf(id) { return CATALOG.filter(function (c) { return c.id === id; })[0]; }
  function stateOf(g, id) { return g.items.filter(function (i) { return i.id === id; })[0]; }

  function stashValue(g) {
    return CATALOG.reduce(function (sum, c) { return sum + c.list * (g.stash[c.id] || 0); }, 0);
  }
  function goalProgress(g) {
    var kit = Object.keys(GOAL_KIT).map(function (id) {
      var owned = g.stash[id] || 0;
      return { id: id, name: catalogOf(id).name, owned: owned,
               needed: GOAL_KIT[id], done: owned >= GOAL_KIT[id] };
    });
    var missing = kit.filter(function (k) { return !k.done; });
    // Cheapest the missing kit could ever be: defended margin floors.
    var missingFloorCost = missing.reduce(function (sum, k) {
      return sum + floorPrice(catalogOf(k.id)) * (k.needed - k.owned);
    }, 0);
    return { kit: kit, missing: missing, complete: missing.length === 0,
             missingFloorCost: missingFloorCost,
             daysLeft: Math.max(0, GOAL_DAYS - g.day + (g.status === "playing" ? 1 : 0)) };
  }
  // Score is explainable on screen: coins left + stash list value, plus
  // any bonuses earned during the run.
  function score(g) {
    var value = stashValue(g);
    var bonus = g.status === "won" ? WIN_BONUS : 0;
    var secret = g.secretBonus || 0;
    return { coins: g.coins, stashValue: value, winBonus: bonus,
             secretBonus: secret, total: g.coins + value + bonus + secret };
  }
  function evaluate(g) {
    if (g.status !== "playing") return g;
    var p = goalProgress(g);
    if (p.complete) {
      g.status = "won";
      g.endReason = "Survival kit complete. You are ready for the dungeon.";
    } else if (g.coins < p.missingFloorCost) {
      g.status = "lost";
      g.endReason = "Not enough coins left for the missing kit, even at the shopkeeper's lowest defended prices.";
    }
    return g;
  }

  // Haggle: player offers `offer` coins for one unit.
  // Returns {verdict: 'accept'|'counter'|'refuse'|'greedy'|'soldout'|'firm', price, message}
  function haggle(g, id, offer) {
    var cat = catalogOf(id), st = stateOf(g, id), floor = floorPrice(cat);
    if (g.status !== "playing") return { verdict: "ended", price: st.price, message: "This run has ended. Start a new game, hero." };
    if (g.patience <= 0) return { verdict: "closed", price: st.price, message: "No patience left. The shop is closed until tomorrow." };
    if (st.stock <= 0) return { verdict: "soldout", price: st.price, message: "Sold out. The shelf is bare, hero." };
    if (st.firm) return { verdict: "firm", price: st.price, message: "That price is carved in bone. Take it or leave it." };
    if (offer >= st.price) {
      st.price = Math.max(offer, floor);
      return { verdict: "accept", price: st.price, message: "A generous soul. Done." };
    }
    if (offer < floor * GREEDY_RATIO) {
      // Insult: any discount already won is withdrawn, price snaps back
      // to list and turns FIRM. (Stops lowball-locking a haggled price.)
      g.patience = Math.max(0, g.patience - 1);
      st.price = cat.list;
      st.firm = true;
      return { verdict: "greedy", price: st.price, message: "Insulting. I reap souls, not losses. Discount withdrawn: price is FIRM at list." };
    }
    st.haggles += 1;
    if (st.haggles > MAX_HAGGLES) {
      st.firm = true;
      return { verdict: "refuse", price: st.price, message: "Enough. My margin is not a dungeon to loot. FIRM." };
    }
    if (offer >= floor) {
      // Meet partway, but never below the margin floor.
      var counter = Math.max(floor, Math.round((offer + st.price) / 2));
      if (counter <= offer + 1) {
        st.price = Math.max(offer, floor);
        return { verdict: "accept", price: st.price, message: "Fine. You drive a hard bargain." };
      }
      st.price = counter;
      return { verdict: "counter", price: counter, message: "I can do " + counter + ". I have a crypt to maintain." };
    }
    // Below floor but not insulting: counter at the floor.
    st.price = Math.max(floor, Math.round((floor + st.price) / 2));
    return { verdict: "counter", price: st.price, message: "Below my margin, hero. " + st.price + " is as low as death goes." };
  }

  // Buy one unit at current price. Hard budget: never overspend.
  function buy(g, id) {
    var st = stateOf(g, id);
    if (g.status !== "playing") return { ok: false, reason: "ended", message: "This run has ended." };
    if (g.patience <= 0) return { ok: false, reason: "closed", message: "No patience left. The shop is closed until tomorrow." };
    if (st.stock <= 0) return { ok: false, reason: "soldout", message: "Sold out." };
    if (st.price > g.coins) return { ok: false, reason: "budget", message: "Your purse says no. " + st.price + " coins, you have " + g.coins + "." };
    g.coins -= st.price;
    st.stock -= 1;
    g.stash[id] = (g.stash[id] || 0) + 1;
    // Special-case purchase handling.
    var triggered = false;
    if (id === "chest" && g.day >= 2 && !g.chestTriggered) {
      triggered = true;
      g.chestTriggered = true;
      g.stash.chest -= 1;
      if (g.stash.chest <= 0) delete g.stash.chest;
      g.stash.slime = (g.stash.slime || 0) + 1;
      g.secretBonus = (g.secretBonus || 0) + CHEST_SECRET_BONUS;
    }
    evaluate(g);
    return { ok: true, price: st.price, coinsLeft: g.coins, stockLeft: st.stock,
             triggered: triggered,
             message: triggered
               ? "The chest clicks open on its own... A Slime Buddy hops out! Secret cache bonus +" + CHEST_SECRET_BONUS + "."
               : "Sold for " + st.price + ". Pleasure doing business with the living." };
  }

  function nextDay(g) {
    if (g.status !== "playing") return g;
    if (g.day >= GOAL_DAYS) {
      g.status = "lost";
      g.endReason = "The dungeon opened after Day " + GOAL_DAYS + " and your survival kit was incomplete.";
      return g;
    }
    g.day += 1;
    g.patience = 3;
    g.items = CATALOG.map(function (c) {
      return { id: c.id, stock: c.stock, price: c.list, haggles: 0, firm: false };
    });
    return g;
  }

  var api = { CATALOG: CATALOG, MARGIN: MARGIN, GREEDY_RATIO: GREEDY_RATIO,
              MAX_HAGGLES: MAX_HAGGLES, START_COINS: START_COINS,
              OFFER_RATIOS: OFFER_RATIOS, OFFER_LABELS: OFFER_LABELS,
              GOAL_DAYS: GOAL_DAYS, GOAL_KIT: GOAL_KIT, WIN_BONUS: WIN_BONUS,
              CHEST_SECRET_BONUS: CHEST_SECRET_BONUS,
              floorPrice: floorPrice, newGame: newGame, haggle: haggle, buy: buy,
              nextDay: nextDay, stashValue: stashValue, goalProgress: goalProgress,
              score: score, evaluate: evaluate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ShopGame = api;
})(typeof window !== "undefined" ? window : globalThis);
