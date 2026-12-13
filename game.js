// Dungeon Shopkeeper — defended-economy haggling core.
// Pure logic, no DOM. Works in browser (window.ShopGame) and Node (module.exports).
(function (root) {
  "use strict";

  var CATALOG = [
    { id: "potion", name: "Healing Potion", sprite: "data:image/png;base64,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", cost: 12, list: 30, stock: 5, blurb: "Restores 50 HP. No refunds if you die anyway." },
    { id: "sword",  name: "Reaper Sword",   sprite: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAIIUlEQVR4nKWWfYxcZRXGf+d933vvzM5ut91ul7ZQ2lIawCof5SMWUjCKEFAIShsg0T9IhIgg2ACiIVqwkAgiNoWYSottFfwkjdFW0iioUbQasRVakA/7QaX0c7ft7uzOzL3vOf4xs9tSWqR4/pncyZw5z32ec85zxCQyEsKxhQiYAdp8Tjwmggk4BzFAb7nG5ZOvNuqGaoFzrpUcMBqEYyx5RBDmHSKCSgQniHMUiXJjmEcRC9auXY07JEUVzjz9QtKQEN7XW7fCAPGCYKgYMXGoFKTqCerZcNJLlnrDkWOWYJpjPuFXzz5HSMtEs/+PAQlg0gQlIiQWUQ3cVJ5H76gB/rj2t6QGpopzgE94edMOtvcOkpvijfcPwAATAwHnBAUUj1idrZVX2NM1ZJmBEXHOU48Few/U+MPf1uGc4K2Zf+wAhiUQMAxxRpEqHs9d5fmsrvyeFauXWiVtY9uunRx/XA8AixYtpfuEqTipYwQkC1isEw7VtNnRRyk48hNr6u7BeYGgeDHyZJB+209WaVhbUgaL1IYULYz7v/ko/dUGXRMLhAAilFTI6wliLh612DDV0hotADGw0KTPBSEG2Ny+hc/3zOOehfOto3sUijB96iTKWeDWefOZcdZZJG0pUQqWL1xGovCDHd+SsQPjDmPgPbBvwcAZeMAJ9WwAulLq7TVrSCRrS3ARnAgL7l+MuAx1gerAEKkGrF+RoNJeGUOlv4LEFgNyCJAjQTJvmAPnC3ApeKglg1xw8idNGzlPPvUkZsZpUyZTy3PuW/AIeeqYfOJUooMsCXz/3od5oLpALtx/LiKCMwjDhYc/zeydvdAasyayFKLy9PG/YSjNOf0Dp6AuwZnHoYjAtx96DNLA1GlTqecFHS5jlJb50JZTpZQFRKW5EVUQ9foOAHIEAAQwB+KEPI98dOblRBVb8ZPl1K1G5oW+vXt4YvkaZs46m4ZXzIyh/kEef2gR06unyMrqEohgUVFVHHKQAYBN6Qv8p30zagXOtb73jtl7rgRniHh+maxm55g3+finrrQ0ceSak6UJ/X372PDyDsZPHU90Clqw7q/Pk2UZNw98Tnoa3TTqDbwYvkjwOEzdIXtA4Hfu16wZtcJM8yYbopR0lFzorkLTAjNYaat4tXODPXrFMkQ8eSw4ZeKJ3LlwORNOnsKocWMZLBoE51n/3N+paCYLB7+KqhKdQa6gDlNDTAlGRHzTKsRg0ApWbfwZDFW5YtZnSHKwDH7R+QxLsyUsfmqxVTuH6Nt3gBnTp9PelnL7Hfdw5nkfplBhQPbzyIKHKUmZp3evkFGdXYiBLxwuAupBY1NmG2agZau5GM45arvWUkiV0J4hewOSQeGH6O3cY/WOAhpCe3s7pSzltlu/BkmZatHAEwjSRknLlDI4rjaerO6x2Hw5URtx7uEIgoeiqUH0dZwqfX/5EYEqK5ddzECKXf2J8ySO6bJlT/0Q00jn2A56Ojq54ysPcOrMs8lNaUTl2TUr2f3iNlbbChn/1jhSTTAVUNAYEWtKLXqwyd/mBW3aRknKklpmQkEjbqdUKzGUVo0kweWKdzCho8Jd8+9HXIkiNm8AXyg+d6QRSaNSapQBI6qBGu4IWx44bAxDBPPcULqUzW1b7Yl7y8S0n3FXLOat19Zx342PkY+exuiZs5lxzgdpFArmaVjB4w8/wu17bpbr++fQiDWCSxBzEJsA3l609WyOcOjMW2Go5oypjyNUU2mMbjenkOpGhgZeY0ftdToanp5sNg1JcC7SVqmQOGX61okyQduhMNKiBEExUw5efK2byFo6tCbvbWZkTpEiEP0AhYO5U88j0z57/DtduKxCaWI3t930DH2905l9xwJUHEsf+S5dByryzKafU5gjOAFRMNdcasNdZ0f2nMCh7JjHUmV91z8osjpUd1qNBtt7L6K9o87EwYwp3Sn7tm2ktvN18ljmo6+cI6NDJ5gRzFCLmAW8aVPWoxQekePQq1gFXOK4MVzGtu7X7PKZXRSZsPr5/Zw/qZ85s7qZdnoPkT189usHqNairHrjFZxzJN5hUXGagBQHKf8fMSKBmfFCx1qeqC1hxqejFaP38+r6f1GLRrSU/toAg31vcOf1H8Gqm+g+4xwyS3no5oZkeUSlxCXhKi4ZvKYl+VHa/nAJFIg+YmbsatvBSz1/sunl4ynnDSykOBfJzZB6GwPZaeS+C2UPPcW/KULG5hP6zeUNcMK5uy9oWeZ7Kw4QvjjqUpw1GRh0Q8z52Bn8c+M6XDTKWYkY29i0pY9r6/PkKubwvUULeK7yZ/vCYDud5X08ds8MhBI33L2+aeXHGGFX11smMoSkAW0MojkURYHFlIjHZTXKwdNVrTC6dxylrI1k7Fja2zK06CUrthDTDnJC80oSBdyR78vhOKQv5bLJU+2iuefz5W/cwtZVd/Pgg7toxILCwe6+nIl7p8mSgTUQIQ8FXgMuGNcddzYDWb8ZHilqOOe4rvdLcu3+W5oADl/6hwNonQHBe4er7kaGXsbyGnntTTQ7iYYOMm7bFBmXT2gmOCVRB1IQFcbsPoFS6BfnHB7BI/TUxxN9xMf3NgEGyNyTT7WzTuvlpmsmECxhy4sD3P3j7Xg3SX66dQMBENER2vKgBBwqNnIxI9p0u0IQ1dbsvwuIFgMGBOcE8yk1K+O1wq56zui8WzpsEi6pYlZBoo78YZI3tfa0NieCFr7pdEhzmci70H84lrknnWjmUoaigRMCMC8ulFnbLyb1GTTeaSYj4Y6w5Yab790GopWmwH8BFXnWpX0JpOsAAAAASUVORK5CYII=",  cost: 45, list: 95, stock: 2, blurb: "Harvests souls. And discounts, apparently." },
    { id: "chest",  name: "Mystery Chest",  sprite: "data:image/png;base64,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",  cost: 25, list: 60, stock: 3, blurb: "Could be gold. Could be teeth. No shaking." },
    { id: "slime",  name: "Slime Buddy",    sprite: "data:image/png;base64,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",  cost: 8,  list: 22, stock: 4, blurb: "Loyal. Squishy. Eats your leftovers." }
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
