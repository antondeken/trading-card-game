# Card Lab

A theme-neutral prototyping lab for a collectible card game. You can play it against the computer or a friend, design new cards without writing code, build decks, and run thousands of computer-vs-computer games to find cards that are too strong or too weak.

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
| **Play** | Three modes: you vs the computer, two players on one screen (hot-seat, with a "pass the device" screen between turns), or watching the computer play itself. **Sandbox tools** let you put any card into a hand, max out Energy, heal, or ready units, which is handy for testing a specific interaction. |
| **Decks** | Deck builder with filters, cost curve, legality checks and random fill. |
| **Cards** | Card editor. Pick keywords, then add abilities as *trigger → effect → target*. Rules text is generated automatically, so what the card says is always what it does. **Playtest** starts a game with two copies of the card in your hand. |
| **Simulator** | Runs AI-vs-AI games (about 1,000 per second) and reports win rates per faction, deck and card. Cards that swing games unusually hard get flagged *too strong?* or *too weak?*. Click a card to jump to its editor. |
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

## Suggested workflow

1. **Design** a card in the Cards tab. Write *why* it exists in Designer notes.
2. **Playtest** it (the button in the editor) and use the sandbox tools to set up the situation you care about.
3. **Simulate.** Use *Random decks* mode for judging cards and *Round robin* for judging decks. Look at *Impact* and the flags.
4. **Adjust** the numbers, note the change ("v0.5: 4/3 → 3/3, sim said strong"), and re-run.
5. Every save is recorded on the **History** tab. You can see what each save changed and go back to any point, or revert everything to the last version from GitHub.

The simulator's numbers come from the computer playing both sides. It plays reasonably, but it's greedy (it looks one action ahead) and can undervalue cards whose payoff comes several turns later. Use the flags as a starting point and confirm by playing.

### Command-line tools

```
npm run sim                                   # 400 games, random decks
npm run sim -- --mode rr --games 100          # every saved deck vs every other
npm run sim -- --mode h2h --decks aggro-a,control-cd --games 500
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
  js/ui/             the six tabs
server.js            tiny local server (serves the app, saves the JSON files)
tools/               simulate.js, replay.js, selftest.js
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
4. If the AI should value it, adjust `unitValue` in `public/js/engine/ai.js`.
5. Add a case to `tools/selftest.js` and run `npm test`.

Tip: run `git init` in this folder and commit after each balance pass. That gives you a full history of every card change.
