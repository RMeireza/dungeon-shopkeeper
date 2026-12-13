# Dungeon Shopkeeper

Collect the Reaper Sword, Healing Potion and Slime Buddy in 3 days with
120 coins by haggling against a reaper who defends his margin.

Built for the OpenUI Buildathon (Application track): a tap-and-click
haggling game with a defended economy. The shopkeeper protects his margin,
refuses greedy offers, sells out, and your 120-coin purse is a hard budget.
Negotiation, not dungeons, is the pitch.

## How to win

Collect the survival kit (Reaper Sword + Healing Potion + Slime Buddy)
before the dungeon opens after Day 3. List prices total 147 coins, so the
kit only fits the 120-coin purse with real haggling. Fair offers buy the
kit for 93 coins total, leaving 27 (score 224). Route balance is
enumerated in the tests: only three strategy families can win, and
hybrids that waste coins cannot. The Mystery Chest just sits there,
unopened.

Score = coins left + stash list value, +50 win bonus. You lose by sleeping
after Day 3 with an incomplete kit, or by spending so much that the missing
kit is unaffordable even at the shopkeeper's defended floor prices.

## Haggle rules

- Offer chips: Lowball 25% (risky) / Fair 60% / Near ask 85%.
- Every offer tap counts as a haggle, max 4 per item. Switching offers
  still counts. After the 4th tap, the price is firm.
- Counters never break the margin floor (cost + 25%).
- A greedy lowball withdraws any discount: price snaps back to list,
  turns FIRM, and costs shopkeeper patience.
  Zero patience closes the shop until tomorrow.
- Hard budget: you cannot spend coins you do not have. Over-budget prices
  turn red and the buy button disables.
- Stock sells out; sleeping restocks for the next day. Progress persists
  in `localStorage`.
- Sound effects are synthesized with WebAudio — no audio files. Tap,
  counter chime, greedy/FIRM thud, buy coins, win fanfare, and a mocking
  wah-wah trombone when the run ends. The header toggle mutes; the choice
  persists, and audio only starts after your first tap.

## Run it

Open `index.html` in any browser. No build step, no dependencies,
no image files: sprites are inlined as data URLs.
`dungeon-shopkeeper-playtest.html` is the same game as a single
self-contained file, handy for phones.

Logic tests (143 checks, including route enumeration):

```sh
node test.js
```

## OpenUI Gateway dialogue

The shopkeeper's dialogue spec (greeting, banner, item pitch, greedy /
counter / accept / sold-out lines) was generated through the Thesys OpenUI
Gateway with the free `google/gemini-3.6-flash-free` model and is committed
as `demo/generated-spec.js`. The game loads it when present and falls back
to built-in lines offline; the footer badge names the live source.

Regenerate it with your own Thesys API key:

```sh
THESYS_API_KEY=your-key python3 gateway/generate_haggle.py
# optional: THESYS_MODEL=<model> to override the free default
```

The key is read from the environment only and is never written to disk.

## Screenshots

See the demo video submitted with the buildathon entry for the goal
card, greedy refusal (PRICE FIRM), fair counter and YOU WIN screens.
No image files are needed to run the game: all sprites are inlined
as data URLs in `index.html` and `game.js`.

## Credits / disclosure

- Sprites: AI-generated sheet (Gemini), cut to transparent PNGs and
  inlined as data URLs for this project. Not hand-drawn.
- Dialogue: generated via the Thesys OpenUI Gateway free model above,
  with a static fallback in `index.html`.
- Game design, economy rules and code: this repository.

See `DEMO-PACK.md` for the 60-second demo script and submission notes.
