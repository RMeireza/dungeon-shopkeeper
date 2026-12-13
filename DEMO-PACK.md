# Dungeon Shopkeeper — Demo Pack

OpenUI Buildathon, Application track (usefulness / interface fit / UX
polish). Entries close **Dec 21, 14:59 WIB** (Dec 20, 23:59 PT).

One line: Collect Sword, Potion and Slime Buddy in 3 days with 120 coins
by haggling against a reaper who defends his margin.

## Verified status

- `node test.js` — 143/143 checks pass (incl. route enumeration).
- Phone playtest done: goal card, offer selection highlight (gold =
  selected, red dashed = risky Lowball), haggle-limit note, YOU WIN /
  GAME OVER panels all exercised on a real phone.
- Gateway dialogue generated via the Thesys OpenUI Gateway free model
  `google/gemini-3.6-flash-free` (zero balance, no credits/BYOK);
  committed spec in `demo/generated-spec.js`, static fallback offline.
- Defended economy: margin floor cost + 25%, greedy offers turn the price
  FIRM and cost patience, 120-coin hard budget, stock/sold-out, next-day
  restock, `localStorage` save, reset, SAVE badges, keyboard-accessible
  item cards.
- Sound: synthesized WebAudio SFX, zero audio assets (tap, counter chime,
  greedy/FIRM thud, buy coin arpeggio, win fanfare, mocking wah-wah
  trombone on game over). Header mute toggle persisted in `localStorage`;
  AudioContext starts only on a tap, never on load.
- Win math: kit list total 147 vs 120-coin purse (haggling required;
  150 would fit at list). Defended floors total 82. Verified winning
  path (Fair offer x3 per item) buys at 62 + 18 + 13 = 93 coins,
  27 left, score 224. Near-ask x3 totals 119, wins with 1 left.
  Route enumeration in tests: exactly three strategy families can win;
  coin-wasting hybrids cannot.

## Demo script (~60 seconds, phone screen-record, sound on + record audio)

1. (0:00) Open the shop, point at the goal card. "Collect Sword, Potion
   and Slime Buddy in 3 days. 120 coins, list prices total 147, so haggle
   hard. The reaper defends his margin."
2. (0:10) Tap Reaper Sword (95). Tap Lowball (24, marked risky). Greedy
   refusal: price turns FIRM, patience heart drops. "Insult him and
   haggling is over."
3. (0:25) Tap Healing Potion (30). Tap Fair offer (18). Counter: 24,
   SAVE 6 badge. Tap Buy. Coins drop, stash updates. "Fair haggling
   works, but never below cost plus margin."
4. (0:40) Tap the Mystery Chest and leave it unopened: "Could be gold.
   Could be teeth. No shaking." Then point at a price over your remaining
   coins turning red. "Hard budget: you cannot spend coins you do not
   have."
5. (0:50) Finish the kit (or show the kit checklist ticking) for the
   YOU WIN panel: score = coins left + stash value + 50. Or sleep to
   Day 2 and show the Day 2/3 score bar.
6. (0:58) End on the shop screen, point at the footer: "Dialogue
   generated via the Thesys OpenUI Gateway free model, static fallback
   offline."

## Screenshots

- `demo/screenshot-goal.png` — goal card, kit checklist, live score
- `demo/screenshot-win.png` — YOU WIN, score 224 breakdown
- `demo/screenshot-polished.png` — shop screen, generated greeting
- `demo/screenshot-greedy.png` — lowball refusal, PRICE FIRM
- `demo/screenshot-counter.png` — fair counter 30 to 24, SAVE 6
- `demo/screenshot-haggle-note.png` — haggle-limit rule note
- `demo/screenshot-offer-selected.png` — selected offer highlight
- `demo/screenshot-sound.png` — header Sound on toggle

## Submission checklist

- [x] Game polished and phone-playtested; tests 143/143, sound verified
- [x] Gateway dialogue live via free model; footer badge verified
- [ ] Record ~60s demo video per script above
- [ ] Save build on the OpenUI entry page (name, one line, Application
      track, this repo link, demo video)
- [ ] Public X post with video + project link, tagging @openuidev
      (entry counts only after the post)
- [ ] Submit before Dec 21, 14:59 WIB
