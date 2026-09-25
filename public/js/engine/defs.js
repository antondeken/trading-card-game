// The building blocks cards are made of. The engine, the card-text generator and the
// card editor all read from these tables, so adding an entry here (plus its handling in
// engine.js) makes it available everywhere.

export const FACTION_KEYS = ['A', 'B', 'C', 'D', 'N'];

export const DEFAULT_FACTIONS = {
  A: { name: 'Faction A', color: '#e0564a', identity: 'Aggressive: Swift units, direct damage and attack buffs.' },
  B: { name: 'Faction B', color: '#a05ad6', identity: 'Attrition: Poison, Toxic, Doom and Drain wear the opponent down.' },
  C: { name: 'Faction C', color: '#3d8fe0', identity: 'Control: card draw, Stun, Energy ramp and board sweepers.' },
  D: { name: 'Faction D', color: '#d9a929', identity: 'Defensive: Guard, Shield, Block and healing.' },
  N: { name: 'Neutral', color: '#8a94a6', identity: 'Usable in any deck.' },
};

// Keywords printed on units. `valued` keywords carry a number (e.g. Toxic 2).
export const KEYWORDS = {
  guard: { name: 'Guard', desc: 'Enemies must attack units with Guard before they can attack anything else.' },
  swift: { name: 'Swift', desc: 'Can attack the turn it is played.' },
  shield: { name: 'Shield', desc: 'Prevents the next damage this unit would take, then breaks.' },
  toxic: { name: 'Toxic', valued: true, desc: 'Whenever this deals damage, it also applies that many Poison (Toxic 2 = 2 Poison).' },
  drain: { name: 'Drain', desc: 'Damage this unit deals also heals your leader by the same amount.' },
  lethal: { name: 'Lethal', desc: 'Any damage this unit deals to another unit destroys it.' },
  ranged: { name: 'Ranged', desc: 'Takes no damage back when it attacks a unit.' },
};

// Temporary conditions that effects put on units or leaders.
export const STATUSES = {
  poison: { name: 'Poison', desc: "At the start of its owner's turn it takes damage equal to its Poison (ignores Block and Shield), then Poison goes down by 1." },
  doom: { name: 'Doom', desc: "At the start of its owner's turn Doom counts down by 1. When it reaches 0 the unit is destroyed." },
  stun: { name: 'Stun', desc: "Can't attack during its owner's next turn." },
  block: { name: 'Block', desc: "Absorbs damage before Health does. Wears off at the start of its owner's turn." },
};

// When an ability happens. `label` is printed as "Label: effect."; `lead` is printed as "Lead, effect."
export const TRIGGERS = {
  onPlay: { label: 'On Play', desc: 'When this card is played. The only trigger that lets the player choose targets.' },
  onDeath: { label: 'On Death', desc: 'When this unit dies.', unitOnly: true },
  onAttack: { label: 'On Attack', desc: 'When this unit attacks, before damage is dealt.', unitOnly: true },
  onDamaged: { label: 'When Damaged', desc: 'Whenever this unit takes damage and survives.', unitOnly: true },
  turnStart: { label: 'Turn Start', desc: 'At the start of your turn.', unitOnly: true },
  turnEnd: { label: 'Turn End', desc: 'At the end of your turn.', unitOnly: true },
  allyPlayed: { label: 'Ally Played', lead: 'Whenever you play another unit', desc: 'Whenever you play another unit.', unitOnly: true },
  spellCast: { label: 'Spell Cast', lead: 'Whenever you cast a spell', desc: 'Whenever you cast a spell.', unitOnly: true },
};

// What an ability does. `params` drives the editor form.
// `leaders`: whether the effect does anything when it hits a leader.
export const EFFECTS = {
  damage: { label: 'Deal damage', params: ['amount', 'target'], leaders: true },
  heal: { label: 'Restore Health', params: ['amount', 'target'], leaders: true },
  block: { label: 'Give Block', params: ['amount', 'target'], leaders: true },
  poison: { label: 'Apply Poison', params: ['amount', 'target'], leaders: true },
  doom: { label: 'Apply Doom', params: ['amount', 'target'] },
  stun: { label: 'Stun', params: ['target'] },
  buff: { label: 'Change Attack/Health', params: ['attack', 'health', 'target'] },
  grant: { label: 'Give a keyword', params: ['keyword', 'target'] },
  destroy: { label: 'Destroy', params: ['target'] },
  bounce: { label: "Return to owner's hand", params: ['target'] },
  cleanse: { label: 'Remove Poison/Doom/Stun', params: ['target'], leaders: true },
  draw: { label: 'Draw cards', params: ['amount'] },
  summon: { label: 'Summon a unit', params: ['cardId', 'amount'] },
  gainEnergy: { label: 'Gain Energy this turn', params: ['amount'] },
  gainMaxEnergy: { label: 'Gain max Energy', params: ['amount'] },
};

// Who an effect hits.
//  chosen: the player picks (only On Play; other triggers pick randomly instead)
//  leaders: can include a leader
//  needsUnit: only makes sense on a unit card (refers to "this unit"/"other")
export const TARGETS = {
  enemy: { label: 'Chosen enemy (unit or leader)', chosen: true, leaders: true, text: 'an enemy', randomText: 'a random enemy' },
  enemyUnit: { label: 'Chosen enemy unit', chosen: true, text: 'an enemy unit', randomText: 'a random enemy unit' },
  ally: { label: 'Chosen ally unit', chosen: true, text: 'an ally unit', unitText: 'another ally unit', randomText: 'a random ally unit' },
  friendly: { label: 'Chosen ally unit or your leader', chosen: true, leaders: true, text: 'an ally unit or your leader', unitText: 'another ally unit or your leader', randomText: 'a random ally or your leader' },
  unit: { label: 'Chosen unit (any side)', chosen: true, text: 'a unit', unitText: 'another unit', randomText: 'a random unit' },
  any: { label: 'Chosen target (anything)', chosen: true, leaders: true, text: 'any target', randomText: 'a random target' },
  self: { label: 'This unit', text: 'this unit', needsUnit: true },
  ownLeader: { label: 'Your leader', leaders: true, text: 'your leader' },
  enemyLeader: { label: 'Enemy leader', leaders: true, text: 'the enemy leader' },
  allEnemyUnits: { label: 'All enemy units', text: 'all enemy units' },
  allEnemies: { label: 'All enemies (units + leader)', leaders: true, text: 'all enemies' },
  allAllyUnits: { label: 'All your units', text: 'all your units' },
  otherAllyUnits: { label: 'Your other units', text: 'your other units', needsUnit: true },
  allUnits: { label: 'All units', text: 'all units' },
  allOtherUnits: { label: 'All other units', text: 'all other units', needsUnit: true },
  randomEnemyUnit: { label: 'Random enemy unit', text: 'a random enemy unit' },
  randomEnemy: { label: 'Random enemy (unit or leader)', leaders: true, text: 'a random enemy' },
  randomAllyUnit: { label: 'Random ally unit', text: 'a random ally unit' },
  randomOtherAllyUnit: { label: 'Random other ally unit', text: 'another random ally unit', needsUnit: true },
};

export const DEFAULT_RULES = {
  deckSize: 30,
  maxCopies: 5,
  maxFactionsPerDeck: 2,
  startingHp: 25,
  startingHandFirst: 3,
  startingHandSecond: 4,
  secondPlayerGetsSpark: true,
  startingMaxEnergy: 0,
  energyPerTurn: 1,
  maxEnergy: 10,
  maxBoardSize: 7,
  maxHandSize: 10,
  fatigue: true,
  deckOutLoses: true,
  counterDamage: true,
  mulligan: true,
  turnLimit: 60,
  factions: DEFAULT_FACTIONS,
};
