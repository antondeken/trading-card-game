# Working on Card Lab together

## First-time setup

1. Install [Node.js](https://nodejs.org) 18+ and [Git](https://git-scm.com).
2. Accept the collaborator invite from GitHub (check your email or github.com/notifications).
3. Clone the repo:
   ```
   git clone https://github.com/antondeken/trading-card-game.git
   cd trading-card-game
   npm start
   ```
   Or on Windows, double-click `start.bat`.

## Day-to-day workflow

1. **Get the latest** before you start: `git pull`
2. **Make a branch** for what you're doing: `git checkout -b new-faction-b-cards`
3. Make your changes (in the app or in code). Run `npm test` to check nothing broke.
4. **Commit and push**:
   ```
   git add -A
   git commit -m "Add three new Faction B cards"
   git push -u origin new-faction-b-cards
   ```
5. Open a **Pull Request** on GitHub so the others can look at it, then merge it into `main`.

## Heads-up: the card data files

Cards, decks and rules you edit in the app are saved to `data/cards.json`, `data/decks.json` and `data/rules.json`. If two people edit cards at the same time, Git may report a *merge conflict* in those files. To keep that rare:

- Pull right before you start designing, and push soon after.
- Tell the others which faction/cards you're working on.
- If a conflict happens, keep both sets of changes in the JSON (make sure every card `id` is unique) and run `npm test`.

## Useful commands

| Command | What it does |
|---|---|
| `npm start` | Run the app and open it in the browser |
| `npm test` | Run the self-test |
| `npm run sim` | Run balance simulations from the command line (`-- --compare` for Normal vs Extreme side by side) |
| `npm run arena` | Measure how often one AI level beats another |
| `npm run puzzles` | Check each AI level on positions with a known best play |
