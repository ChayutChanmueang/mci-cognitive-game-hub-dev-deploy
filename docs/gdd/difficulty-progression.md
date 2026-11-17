# Difficulty Progression per Game

> How difficulty is set for a session and how it changes during a session, based on **level** and **score**.
> Source of truth: the game code under `src/game/` (snapshot taken 2026-11-17, branch `dev-deploy`).
> If this document and the code disagree, the code wins. Please update this file when you change it.

---

## 1. How it works across all games

### 1.1 Where the level comes from

- The Game Hub's **daily program preset** decides the level, not the player. Each program item carries a `level` (1–3), and the hub normalises it in [game-hub-screen.js](../../src/ui/game-hub-screen.js).
- Before a minigame launches, the hub writes the level to session storage under the key `selected_game_level` ([main.js](../../src/main.js), `SELECTED_GAME_STORAGE`).
- Each game reads `selected_game_level` once, at scene start. **The level stays the same for the whole session.** No game raises or lowers its level based on how the player is doing.
- Level labels: `1 = ง่าย / Easy`, `2 = ปานกลาง / Medium (Normal)`, `3 = ยาก / Hard`.

### 1.2 Session shape

- Every scored game runs on a **180-second (3-minute) session timer**.
- Score starts at 0. Most games give no penalty for mistakes (see each game).
- At game over, two things are saved:
  - `game_db.pushGameData(score, level, startedAt, endedAt)`, from the game scene (every game except Fry Food).
  - The hub's `minigame:game-over` handler saves `score` + `level` for the game's `gid`. When a game sends an empty level, the hub falls back to the selected level.
- A replay log (`ReplayLogBuffer`) records each answer as correct or incorrect.

### 1.3 Summary table

| Game (slug) | Domain | What the level controls | Changes within the session? | Score rule | Max score / session |
|---|---|---|---|---|---|
| Zoo Feeder (`zoo-feeder`) / Medicine Feeder (`medicine-feeder`) | Attention | Number of conveyor belts (1/2/3) and spawn rate | In theory, yes (speed and receiver at score thresholds). In practice the thresholds can't be reached, so no. | +1 per correctly handled item | Limited by the spawn count, about 75 / 100 / 150 |
| Context Clues (`context-clues`) | Language | Sentence length, number of blanks, number of options | No (stories rotate only) | +5 per completed sentence | Limited by time |
| Postcard Reader (`postcard-reader`) | Memory | Text complexity (simple facts → changed plans → numbers) | No (cards advance through a fixed story) | +6 per correct answer | Limited by time |
| Symmetry Decor (`symmetry-decor`) / Household (`symmetry-decor-household`) | Visuospatial | Grid size, item count, mirror axes, tutorial-hand style | **Yes: ramps every round** | +5 per correctly filled slot | Limited by time |
| Zoo Detective (`zoo-detective`) / Household (`zoo-detective-household`) | Executive / spatial reasoning | Grid size 2×2 / 2×3 / 3×3 (hint-chain length) | No (new puzzle of the same size each round) | +10 per correct placement | Limited by time |
| Fry Food (`fry-food`) | Motor / attention | **Nothing (level is ignored)** | No | +20 per flip | 100 (5 flips) |
| Resting Point (`resting-point`, REST001) | Rest break | Nothing | No | None | — |

Theme variants (`zoo-feeder` ↔ `medicine-feeder`, `symmetry-decor` ↔ `symmetry-decor-household`, `zoo-detective` ↔ `zoo-detective-household`) **share the same progression logic**. Only the art, item sets and texts differ, and the doc covers each pair once.

---

## 2. Zoo Feeder / Medicine Feeder

Files: [zoo-feeder/constants.js](../../src/game/zoo-feeder/constants.js), [zoo-feeder/scenes/UITestScene.js](../../src/game/zoo-feeder/scenes/UITestScene.js), [conveyer.js](../../src/game/zoo-feeder/entity/script/conveyer.js). Game IDs: `ATTN001` (zoo), `ATTN002` (medicine).

**Mechanic:** items roll down conveyor belts toward a receiver. The player lets an item through when the receiver accepts it, and taps to throw it off when it doesn't.

### 2.1 Level settings (fixed for the session)

| Level | Belts | Spawn interval (random per spawn) | Expected items in 180 s |
|---|---|---|---|
| 1 ง่าย | 1 | 2.1 – 2.7 s | ~75 |
| 2 ปานกลาง | 2 | 1.5 – 2.1 s | ~100 |
| 3 ยาก | 3 | 0.9 – 1.5 s | ~150 |

- One shared spawn timer picks a **random belt** each time. More belts therefore means more places to watch and a faster overall item rate.
- Belt speed starts at **150 px/s** for every level.
- Each belt gets a **random receiver** at the start:
  - Zoo: 6 animals; herbivores accept Vegetable, carnivores accept Meat.
  - Medicine: 2 receivers, Oral or Exterior medication.
- Item categories are drawn uniformly from 3 categories: 2 that some receiver accepts, and 1 junk/dangerous category that no receiver accepts.

### 2.2 Score

| Event | Score |
|---|---|
| Accepted item reaches the receiver | +1 |
| Unaccepted item thrown off the belt | +1 |
| Unaccepted item reaches the receiver | 0 (logged as wrong) |
| Accepted item thrown off | 0 (logged as wrong) |

The session ends when the 180 s timer runs out.

### 2.3 Score-based progression inside the session

`addScore()` computes an internal level of `floor(score / 100)`:

| Trigger | Effect |
|---|---|
| Internal level is a multiple of 5 (score 500, 1000, …) | All belts get **+50 px/s** |
| Internal level is a multiple of 10 (score 1000, 2000, …) | All receivers are **re-randomised** |

> ⚠️ **These thresholds can't be reached in practice.** Each item is worth at most 1 point, and a session spawns only about 75–150 items. In real play, belt speed and receivers **never change** during a session. The thresholds look like they were tuned for an older scoring scale.
>
> Also note that `lives = 3` is initialised, but `removeLives()` is never called. There is no lives or fail state.

---

## 3. Context Clues (นักสืบเติมคำ)

Files: [context-clues/constants.js](../../src/game/context-clues/constants.js), [scenes/Gameplay.js](../../src/game/context-clues/scenes/Gameplay.js), [random-quiz.js](../../src/game/context-clues/components/scripts/random-quiz.js).

**Mechanic:** the player drags word cards into the blanks of a sentence.

### 3.1 Level settings (`LevelMap`: 1→easy, 2→medium, 3→hard)

| Level | Blanks per sentence | Options | Avg sentence length (Thai chars) | Content bank |
|---|---|---|---|---|
| 1 easy | 1 | 3 | ~27 (19–37) | 5 stories × 10 sentences |
| 2 medium | 1 | 3 | ~46 (31–58) | 5 stories × 10 sentences |
| 3 hard | **2** | **4** | ~55 (32–73) | 5 stories × 10 sentences |

The UI also adjusts per level (taller question box for medium and hard, tighter padding for hard). That is layout only.

### 3.2 Score and flow

- **+5** for each sentence completed. The value is the same at every level (`Config.IncreaseScore`).
- Wrong drop: the slot flashes red and the player retries. **No penalty** (`DecreaseScore = 0`).
- Stories are played in order, sentence 1 → 10. After 10 sentences (`MaxRound = 10`), the next story is drawn from a shuffled queue that never starts with the story just played.
- **No difficulty change within the session.** Sentences get longer through a story only because the content is written that way, not because the code adapts.
- Timer: when 180 s runs out, the game ends **after the next correct answer**. A sentence in progress is never cut off.

---

## 4. Postcard Reader (Postcard)

Files: [postcard-reader/constants.js](../../src/game/postcard-reader/constants.js), [scenes/Gameplay.js](../../src/game/postcard-reader/scenes/Gameplay.js), [postcard-panel.js](../../src/game/postcard-reader/ui-elements/scripts/postcard-panel.js). Game ID: `MEM001`.

**Mechanic:** the player memorises a postcard, then answers questions about it with the postcard hidden.

### 4.1 Level settings

One **topic** is picked at random per session: farm, mall, beach or hospital. Each topic has 10 postcards per level.

| Level | Avg text length | What makes it harder |
|---|---|---|
| 1 easy | ~50 chars | Simple facts (who, what, where) |
| 2 medium | ~66 chars | A **change of plan**: the distractor is the original plan ("meant to wake at 6, actually woke at 7") |
| 3 hard | ~79 chars | **Numbers and simple arithmetic**: times, counts, prices, change ("10 cows, fed 4, 6 left") |

These are the same at every level:

- Memorise time: **15 s** per card (`MemoryTimeS`).
- **2 questions** per card, asked in random order.
- **3 choices** per question.

### 4.2 Score and flow

- **+6** per correct answer. Wrong answer: the button turns red, **no penalty**, and the game moves to the next question (no retry).
- Cards advance **in fixed order** (`index = postcardsPlayed % 10`), so the player follows one continuous day-trip story.
- **No difficulty change within the session.**
- Timer: when 180 s runs out, the game ends after the remaining questions on the current card are answered.

> Note: `Config.MaxPostcards` (3 / 5 / 5) is defined but **not used**. The 180 s timer alone limits the session.
> The start-menu text for level 1 says "short sentence, one fact" and for level 3 says "3 sentences". The actual data asks 2 questions per card at every level.

---

## 5. Symmetry Decor (animal) / Symmetry Decor Household

Files: [symmetry-decor/constants.js](../../src/game/symmetry-decor/constants.js), [scenes/Gameplay.js](../../src/game/symmetry-decor/scenes/Gameplay.js) (`configMaker`), [level-generator.js](../../src/game/symmetry-decor/components/scripts/level-generator.js).

**Mechanic:** the player drags pieces so the board mirrors a reference half across a symmetry line.

**This is the only game whose difficulty rises during the session.** Every completed puzzle increments `stage` (the round), and the next puzzle is generated procedurally from `(level, stage)`.

### 5.1 Level 1, Easy

| Round (stage) | Grid | Items to mirror |
|---|---|---|
| 1 – 3 | 2 cols × 4 rows | 2 |
| 4 – 6 | 2 × 4 | 3 |
| 7 – 9 | 50% chance 4 × 4, otherwise 2 × 4 | 3 |
| 10 – 12 | 50% chance 4 × 4, otherwise 2 × 4 | 4 |
| 13+ | 4 × 4 | 4 |

Mirror axis: left↔right only (`L-R` or `R-L`, picked at random).

### 5.2 Level 2, Normal

| Round | Grid | Items |
|---|---|---|
| 1 – 2 | 4 × 4 | 3 |
| 3 – 4 | 4 × 4 | 4 |
| 5 – 6 | 4 × 4 | 5 |
| 7 – 8 | 4 × 4 | 6 |
| 9 – 10 | 50% chance 6 × 6, otherwise 4 × 4 | 6 |
| 11 – 12 | 50% chance 6 × 6, otherwise 4 × 4 | 7 |
| 13 – 14 | 50% chance 6 × 6, otherwise 4 × 4 | 8 |
| 15+ | 6 × 6 | 8 |

Mirror axis: any of `L-R`, `R-L`, `T-B`, `B-T` (horizontal or vertical).

### 5.3 Level 3, Hard

| Round | Grid | Items = `min(18, 5 + floor((round − 1) / 2))` |
|---|---|---|
| 1 – 2 | 6 × 6 | 5 |
| 3 – 4 | 6 × 6 | 6 |
| 5 – 6 | 6 × 6 | 7 |
| … | 6 × 6 | +1 every 2 rounds |
| 27+ | 6 × 6 | 18 (cap: one full half of the grid) |

Mirror axis: any of `L-R`, `R-L`, `T-B`, `B-T`.

**Generator details:**

- Each reference item has exactly one mirror target. The `FOUR_WAY`, `QUADRANT` and `DIAGONAL` modes exist in the generator but no level uses them.
- The item count is also capped by the number of cells in the reference half: 4 on a 2×4 grid, 8 on 4×4, 18 on 6×6.
- Each item's sprite is drawn at random, with repeats allowed, from the theme set: 6 animals or 9 household items.

### 5.4 Score

- **+5** for each correctly filled solution slot, awarded once per slot. A round is therefore worth `5 × items`. For example, Easy round 1 = 10 and Hard round 1 = 25.
- Wrong placement: wrong sound and a logged event, **no penalty**. A swap that produces several wrong slots counts as only one error.
- No round-completion bonus. `Config.IncreaseScore` / `DecreaseScore` (100/200/300, 20/50/100) and `MaxRound` exist but are **not used**; the code that applied them is commented out.
- Timer: when 180 s runs out, the game ends **right away** (after a 1.5 s effect), even if a puzzle is unfinished.

### 5.5 Help that differs by level (`TutorialConfig`)

| Level | Hint-hand style | Idle hint | Tap dismisses hint |
|---|---|---|---|
| Easy | hand only | after 15 s | yes |
| Normal | ghost preview (drags a copy of the piece) | after 15 s | yes |
| Hard | ghost preview | after 15 s | **no** |

A one-time tutorial level (2×4 grid, L-R, 3 items) runs on the device's first play. It is tracked in `localStorage`.

> Note: the start-menu `levelDetailTemplate` text differs between themes. Household Easy says "4×4", but the game actually starts at 2×4.

---

## 6. Zoo Detective / Zoo Detective Household (นักสืบในบ้าน)

Files: [zoo-detective/constants.js](../../src/game/zoo-detective/constants.js) (`PuzzleLevelConfig`), [scenes/Gameplay.js](../../src/game/zoo-detective/scenes/Gameplay.js), [random-puzzle.js](../../src/game/zoo-detective/components/scripts/random-puzzle.js).

**Mechanic:** the player places animals or household items on a grid by following a chain of position clues.

### 6.1 Level settings

| Level | Grid | Slots = items in tray | Hints per puzzle | Cell size |
|---|---|---|---|---|
| 1 Easy | 2 × 2 | 4 | 4 | 230 px |
| 2 Medium | 2 × 3 | 6 | 6 | 190 px |
| 3 Hard | 3 × 3 | 9 | 9 | 190 px |

**How each puzzle is built:**

- Items are drawn at random from a pool of 9 icons. The tray holds **exactly** as many items as there are slots, so there are no distractors.
- Hint 1 is an **anchor**: "X is at top-left".
- Every later hint is a **relation** to an item already placed: "Y is above / below / left of / right of X". Together the hints form a random spanning tree, so the deduction chain grows with the grid size.
- Hints appear **one at a time**. The next hint shows only after the current one is satisfied, and satisfied cells lock in place.

### 6.2 Score and flow

- **+10** for each placement that satisfies the current hint, so a full puzzle is worth about 40 / 60 / 90.
- Wrong placement: the cell border flashes red, **no penalty**, and the piece stays movable.
- When a puzzle is solved, a new puzzle of the **same size** is generated. **No difficulty change within the session.**
- Timer: when 180 s runs out, the game ends after the current puzzle is solved. The result is reported with status `"failure"`, which here just means time ran out.

---

## 7. Fry Food (ทำอาหารแสนอร่อย)

Files: [fry-food/constants.js](../../src/game/fry-food/constants.js), [scenes/Gameplay.js](../../src/game/fry-food/scenes/Gameplay.js).

**Mechanic:** the player tilts the phone to slide the food around the pan, then flicks the phone up to flip it.

- **The level has no effect.** The start menu hides level info (`hideLevelInfo: true`), and gameplay never reads the level. Game over sends `level: ""`, so the hub records the program's selected level.
- One random food per session: egg, fried rice, pancake or okonomiyaki. This is visual only.
- Cook time before each flip: **15 s**, the same every time (`minCookTime = maxCookTime = 15000`). Sliding the food around speeds cooking up slightly.
- Flip: hold the phone level for about 0.5 s, then tilt it forward at least 15° within about 0.4 s.
- Score: `flips × 20`. The session ends at **5 flips (100 points)** or when the 180 s timer runs out. The fastest possible session takes about 75 s.
- **No in-session progression.**
- If the device has no accelerometer, the player can exit, which records a score of 0 and marks the game complete.

---

## 8. Resting Point (พักยืดเส้นยืดสาย, `REST001`)

File: [resting-point/scenes/Gameplay.js](../../src/game/resting-point/scenes/Gameplay.js).

- A stretching break: tap a button 20 times to alternate stretch poses. It has no timer, no score and no level.
- The hub inserts it into the program itself, and it is excluded from normal program items. The leftover `Config` / `GameLevels` in its `constants.js` are copied template code and are not used.

---

## 9. Findings and gaps

These matter if the team wants to use level and score for personalization or progression:

1. **No game adjusts difficulty to the player.** The level is fixed per session by the program preset, and only Symmetry Decor ramps up, by round count rather than by performance.
2. **The Feeder score thresholds can't be reached** (500 / 1000 points against roughly 150 items at most). The speed and receiver changes are dead logic in practice.
3. **Fry Food ignores the level entirely.** Levels 1, 2 and 3 play the same.
4. **Scores are not comparable across levels.** Points per correct action are the same at every level, but a correct action is harder at higher levels. For Symmetry Decor, a Hard round is also worth more because it has more items. Any analysis should normalise by level, or use accuracy (correct ÷ total answers from the replay log) instead of raw score.
5. **Scores are not comparable across games.** Units range from +1 to +20 per action, and maximums range from 100 to unbounded.
6. **Several configs are unused:** Feeder `lives`; Postcard `MaxPostcards`; Symmetry `IncreaseScore`, `DecreaseScore` and `MaxRound`; Resting Point `Config`.
7. **Games handle timer expiry differently.** Symmetry Decor stops right away. Context Clues, Postcard Reader and Zoo Detective wait for the current item or puzzle to finish, so a session can run past 180 s.
8. **Some start-menu level descriptions don't match the actual configuration** (Symmetry Household Easy, Postcard levels 1 and 3).
