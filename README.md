# Card Lab

A theme-neutral prototyping lab for a collectible card game. You can play it against the computer or a friend, design new cards without writing code, build decks, and run thousands of computer-vs-computer games to find cards that are too strong or too weak.

Built with Claude Code: I designed the game, the rules and the balancing approach, and tested it; Claude Code wrote the code.

## Running it

Double-click **`start.bat`**. You can also run this from this folder:

```
npm start
```

It opens http://localhost:5173 in your browser. It only needs [Node.js](https://nodejs.org) (18 or newer), with no other installs. Close the window, or press Ctrl+C, to stop it.

## Working on it together

See [CONTRIBUTING.md](CONTRIBUTING.md) for how to clone the repo, make changes on a branch and share them.

## The six tabs

| Tab | What it's for |
|---|---|
| **Play** | Three modes: you vs the computer, two players on one screen (hot-seat, with a "pass the device" screen between turns), or watching the computer play itself. The computer has three skill levels: **Easy**, **Normal** and **Extreme** (see [Computer opponents](#computer-opponents)). **Sandbox tools** let you put any card into a hand, max out Energy, heal, or ready units, which is handy for testing a specific interaction. |
| **Decks** | Deck builder with filters, cost curve, legality checks and random fill. |
| **Cards** | Card editor. Pick keywords, then add abilities as *trigger → effect → target*. Rules text is generated automatically, so what the card says is always what it does. **Playtest** starts a game with two copies of the card in your hand. |
| **Simulator** | Runs AI-vs-AI games (about 500 per second with the Normal AI) and reports win rates per faction, deck and card. Cards that swing games unusually hard get flagged *too strong?* or *too weak?*. Click a card to jump to its editor. Switch the skill to **Extreme** to double-check a result with much better play (slower; it uses several CPU cores). |
| **Rules** | Full rules, keyword glossary, and editable game settings (Health, deck size, copies, hand size…) plus faction names and colors. |
| **History** | Every save of cards, decks and settings, with what changed. Go back to any earlier point, or **Revert all changes** to get back to the last version from GitHub. Going back is recorded too, so it can be undone. |

## The game (current rules)

- Each leader has **25 Health**. Reduce the enemy's to 0.
- **Energy grows**: +1 max Energy each turn (up to 10), refilled every turn. The second player gets an extra card plus a **Spark** (0 cost, +1 Energy once).
- Decks have **30 cards**, up to **5 copies** of a card, and up to **2 factions** plus Neutral.
- **Combat**: the attacker picks the target (an enemy unit or the enemy leader). Both units deal their Attack to each other. **Damage stays.** New units can't attack on the turn they're played. Up to **7 units** per side.
- **Deck-out loses**: if you have to draw from an empty deck, you lose. A card that would clearly draw you out (its own On Play draws are more than your deck has left) can't be played.

All of these can be changed on the Rules tab, including switches for fatigue damage instead of deck-out loss, and for turning off counter damage (attackers take no damage back).

### Keywords and statuses

| | |
|---|---|
| **Guard** | Must be attacked before anything else. |
| **Swift** | Can attack the turn it's played. |
| **Shield** | Prevents the next damage, then breaks. |
| **Toxic X** | Whenever it deals damage, it also applies X Poison. |
| **Drain** | Damage it deals heals your leader. |
| **Lethal** | Any damage it deals to a unit destroys it. |
| **Ranged** | Takes no return damage when attacking. |
| **Poison** | At the start of the owner's turn it deals damage equal to the Poison (ignoring Block and Shield), then goes down by 1. Works on leaders too. |
| **Doom X** | Counts down at the start of the owner's turn; at 0 the unit is destroyed. |
| **Stun** | Can't attack during its owner's next turn. |
| **Block** | Absorbs damage; wears off at the start of the owner's turn. |

### Triggers and effects in the editor

Triggers: On Play, On Death, On Attack, When Damaged, Turn Start, Turn End, Whenever you play another unit, Whenever you cast a spell.

Effects: deal damage, restore Health, give Block, apply Poison, apply Doom, Stun, change Attack/Health (buffs or debuffs), give a keyword, destroy, return to hand, cleanse, draw, summon a unit, gain Energy this turn, gain max Energy (ramp).

Targets can be *chosen* (enemy, enemy unit, ally, ally-or-leader, any unit, anything), fixed (this unit, a leader), everything of a group (all enemies, your other units…) or random. Only **On Play** abilities let the player choose. On other triggers, "chosen" targets are picked at random.

## The starting set (24 cards + 2 tokens)

Factions have placeholder names (A–D) and a mechanical identity. Rename them on the Rules tab once you have a theme; cards only store the letter.

- **A: Aggressive.** Swift units, direct damage, attack buffs.
- **B: Attrition.** Poison, Toxic, Doom, Drain.
- **C: Control.** Card draw, Stun, Energy ramp, sweepers.
- **D: Defensive.** Guard, Shield, Block, healing.
- **N: Neutral.** Usable in any deck.

| Card | Fac | Cost | Stats | Text |
|---|---|---|---|---|
| Striker | A | 1 | 2/1 | Swift. |
| Frenzy | A | 1 | Spell | Give an ally unit +2/+1. Give it Swift. |
| Bolt | A | 2 | Spell | Deal 3 damage to an enemy. |
| Charger | A | 3 | 4/2 | Swift. |
| Warlord | A | 5 | 4/4 | On Play: Give your other units +1/+1. |
| Crawler | B | 1 | 1/2 | Toxic 1. |
| Poison Dart | B | 1 | Spell | Apply 2 Poison to an enemy. |
| Leech | B | 3 | 3/3 | Drain. |
| Curse | B | 3 | Spell | Apply Doom 2 to an enemy unit. Stun it. |
| Plaguebearer | B | 5 | 3/3 | Toxic 1. On Play: Apply 1 Poison to all enemies. |
| Jolt | C | 1 | Spell | Deal 1 damage to an enemy unit. Stun it. |
| Channeler | C | 2 | 1/3 | On Play: Gain 1 max Energy. |
| Insight | C | 2 | Spell | Draw two cards. |
| Shockwave | C | 5 | Spell | Deal 2 damage to all enemy units. |
| Sage | C | 5 | 3/5 | Turn End: Draw a card. |
| Sentry | D | 2 | 1/4 | Guard. |
| Fortify | D | 2 | Spell | Gain 5 Block. Draw a card. |
| Mender | D | 3 | 2/4 | On Play: Restore 4 Health to your leader. |
| Guardian | D | 5 | 3/3 | Guard. Shield. |
| Bastion | D | 7 | 5/7 | Guard. |
| Starter | N | 1 | 2/2 | — |
| Scout | N | 2 | 2/1 | On Death: Draw a card. |
| Caller | N | 3 | 2/2 | On Play: Summon two 1/1 Tokens. |
| Brute | N | 5 | 5/5 | — |
| Spark *(token)* | N | 0 | Spell | Gain 1 Energy this turn. |
| Token *(token)* | N | 1 | 1/1 | — |

Five starter decks are included: Aggro (A), Attrition (B+D), Control (C+D), Tempo (A+C) and Poison Aggro (A+B).

### Balance status at hand-off

The first draft went through four rounds of simulation. Each change is recorded in the card's *Designer notes*. With random decks, the factions currently win 45–56% of games, and the starter decks win 45–58% against each other. Going first vs. second is about 50/50.

**Open question:** **Guard** keeps coming out as the strongest mechanic, and Guardian and Bastion still get flagged even after three nerfs. Guard plus high Health shuts down small aggressive units. Options to try: give Faction A a way past Guard (e.g. a "Pierce" keyword, or "destroy a Guard unit"), limit Guard to low-Attack units, or make Shield and Guard never appear on the same card.

**Update with the Extreme AI (2026-09-25):** 10,000 random-deck games played at both Normal and Extreme (`npm run sim -- --compare --games 10000`) suggest Guard is mostly strong against the greedy Normal AI, which can't plan its attacks around it. With Extreme, Guardian's impact drops from +13.5% to +2.9% (no longer flagged) and Faction D's win rate from 55% to 49%. Bastion is still on the strong side (+14.5% → +7.8%). Extreme also rates **Caller** and **Sage** as strong (Normal undervalues them), no longer finds Scout and Brute weak, and the A+C faction pair goes from 43% to 55%. Worth confirming by playing before changing cards.

## Computer opponents

| Level | How it plays | Measured strength |
|---|---|---|
| **Easy** | Normal's way of thinking, but sloppy (random noise on every decision) and it doesn't notice when your board threatens to kill it. | Wins about 26% against Normal; still beats a player making random moves about 96% of the time. |
| **Normal** | Tries every legal action on a copy of the game, scores the board, takes the best one, and repeats until ending the turn scores best. One action at a time, no lookahead. This is the simulator's default. | Beats random moves 99% of the time. |
| **Extreme** | Plans whole turns and thinks about your reply (details below). | Wins about 73% against Normal (2,000 games). Solves every puzzle in `npm run puzzles`; Normal misses three of them. |

Strengths come from `npm run arena` on random decks: every deal is played twice with the two AIs swapping seats, so both get the same cards and draws.

**How Extreme works.** Each time it plans, it:

1. Makes a copy of the game where everything it can't see is reshuffled: the order of its own deck, and which of your remaining cards are in your hand.
2. Looks for lethal: an order of plays and attacks that wins this turn.
3. Searches whole-turn plans, merging different orders that reach the same position and keeping the most promising lines at each step.
4. For its best few plans, imagines your reply: it deals you several possible hands, plays your turn with the Normal AI, and scores what's left.
5. Plays the plan with the best average result, one action at a time. If something it couldn't predict happens (it draws a card, a random target gets picked), it plans again.

For its opening hand it tries every choice of cards to send back and plays the first few turns out many times with each, instead of Normal's rule of thumb (send back anything costing 4 or more).

Its board evaluation has the same ingredients as Normal's, with the numbers tuned by thousands of self-play games (`npm run tune`). The numbers are generic (Attack, Health, keywords, Health left, cards in hand…), not per card, so Extreme keeps making sense while you change cards.

**Extreme doesn't cheat.** It never sees your hand or the order of either deck. It does know your deck list and everything that has been played, like a player who has seen your deck before. `npm test` checks this: it gives Extreme two versions of the same game that differ only in hidden cards and requires the same decisions.

In the Play tab Extreme thinks in the background, so the page never freezes. Most moves take well under a tenth of a second (it follows the plan it already made), and its thinking is capped at about 1.5 seconds. In the simulator it gets a fixed amount of thinking per move instead of a time limit, so the same seed always gives the same games.

## Suggested workflow

1. **Design** a card in the Cards tab. Write *why* it exists in Designer notes.
2. **Playtest** it (the button in the editor) and use the sandbox tools to set up the situation you care about.
3. **Simulate.** Use *Random decks* mode for judging cards and *Round robin* for judging decks. Look at *Impact* and the flags.
4. **Adjust** the numbers, note the change ("v0.5: 4/3 → 3/3, sim said strong"), and re-run.
5. Every save is recorded on the **History** tab. You can see what each save changed and go back to any point, or revert everything to the last version from GitHub.

The simulator's numbers come from the computer playing both sides. By default that's the Normal AI, which is fast but greedy (it looks one action ahead) and can undervalue cards whose payoff comes later or that need careful sequencing. To check a finding, pick **Extreme** in the Simulator tab with *Also run Normal on the same games* ticked (or run `npm run sim -- --compare`). Each card then shows its impact at both levels, and the difference (*Skill*) tells you which cards get better or worse with smarter play. Skill is noisy, so use at least a few thousand games. Use the flags as a starting point and confirm by playing.

### Command-line tools

```
npm run sim                                   # 400 games, random decks
npm run sim -- --mode rr --games 100          # every saved deck vs every other
npm run sim -- --mode h2h --decks aggro-a,control-cd --games 500
npm run sim -- --ai extreme --games 400       # same, with the Extreme AI on both sides (uses all cores)
npm run sim -- --compare --games 2000         # the same games at Normal and Extreme, side by side
npm run arena -- extreme normal               # how often one AI level beats another
npm run arena -- "extreme:horizon=3" extreme  # try different Extreme settings (see BUDGETS in extreme.js)
npm run puzzles                               # hand-built positions with a known best play, per AI level
npm run tune -- --write                       # re-tune Extreme's evaluation by self-play (~10 min)
npm run replay -- aggro-a control-cd 7        # print a full AI-vs-AI game log (seed 7)
npm test                                      # rules self-test
```

## Files

```
data/cards.json      all cards (edit here or in the app)
data/decks.json      saved decks
data/rules.json      game settings + faction names/colors
data/history/        every saved version (local only, not uploaded to GitHub)
public/              the app (plain HTML/CSS/JS, no build step)
  js/engine/         rules engine, AI, simulator, shared with the CLI tools
                       players.js   the skill levels (Easy, Normal, Extreme)
                       ai.js        board evaluation + the greedy player (Normal, Easy)
                       extreme.js   the Extreme player; extreme-weights.js is its tuned evaluation
                       aiworker.js  runs Extreme in the background during play
  js/ui/             the six tabs
server.js            tiny local server (serves the app, saves the JSON files)
tools/               simulate.js, arena.js, puzzles.js, tune.js, replay.js, selftest.js
```

### Card format

```json
{
  "id": "jolt",
  "name": "Jolt",
  "faction": "C",
  "type": "spell",
  "cost": 1,
  "abilities": [
    { "trigger": "onPlay", "effect": "damage", "amount": 1, "target": "enemyUnit" },
    { "trigger": "onPlay", "effect": "stun", "target": "enemyUnit" }
  ],
  "notes": "Designer notes go here."
}
```

Units also have `"attack"`, `"health"` and optionally `"keywords": { "guard": true, "toxic": 2 }`. Tokens have `"collectible": false`.

### Adding a new mechanic

When the editor's building blocks aren't enough:

1. Add the keyword, trigger, effect or target to `public/js/engine/defs.js`. The editor, card text and glossary pick it up from there.
2. Implement it in `public/js/engine/engine.js` (`applyToTarget` for effects, `queueTrigger` calls for triggers, `dealDamage`/`attack` for combat keywords).
3. Add a phrase for it in `public/js/engine/text.js`.
4. If the AI should value it, add a weight to `NORMAL_WEIGHTS` and use it in `unitValue` in `public/js/engine/ai.js`. Extreme uses the same evaluation with its own tuned numbers (`extreme-weights.js`); after big changes, re-tune it with `npm run tune -- --write`.
5. Add a case to `tools/selftest.js` and run `npm test`.

Tip: run `git init` in this folder and commit after each balance pass. That gives you a full history of every card change.
