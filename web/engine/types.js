// Shared JSDoc types for the engine. No runtime code.

/**
 * @typedef {'single' | 'double' | 'triple' | 'miss'} SegType
 * @typedef {{ section: number, segType: SegType, value: number, shortName: string }} Segment
 *
 * @typedef {{ id: string, name: string, color: string, score: number,
 *   bestDart: number, eliminated: boolean, benched?: boolean, [extra: string]: any }} Player
 *   benched: sits out the current tiebreak round (not eliminated, just not playing it)
 *
 * @typedef {{ kind: 'sound', id: string }
 *   | { kind: 'announce', text: string }
 *   | { kind: 'voice', text: string }
 *   | { kind: 'animation', id: AnimationId, playerId?: string, fromId?: string, text?: string }} Effect
 *   voice: spoken out loud when the device can speak (muted with the other sounds)
 *
 * @typedef {'cheer' | 'celebrate' | 'bust' | 'hurt' | 'burst' | 'fly'} AnimationId   played by web/ui/fx.js
 *   cheer: a great turn; celebrate: the best there is; bust: the turn is void; hurt: this player was hit;
 *   burst: this player blew up; fly: `text` travels from player `fromId` to `playerId`
 *
 * @typedef {{ kind: 'hit', segment: Segment }
 *   | { kind: 'miss' }
 *   | { kind: 'undo' }
 *   | { kind: 'changePlayer' }
 *   | { kind: 'selectTarget', playerId: string }
 *   | { kind: 'choice', choice: string }
 *   | { kind: 'tick', ms: number, barrier?: boolean }} GameEvent   tick: time passed (countdown games), sent by the screen once a second;
 *   barrier: this tick knocked someone out, so undo stops here (the core sets it)
 *
 * @typedef {'aiming' | 'turnEnd' | 'selectTarget' | 'choice' | 'gameEnd'} Phase
 *
 * @typedef {{ playerId: string, darts: Segment[], total: number, bust: boolean }} TurnSummary
 *
 * @typedef {{ game: string, players: string[], options: Record<string, any> }} GameConfig
 *
 * @typedef {object} GameState
 * @property {GameConfig} config  options already merged with the game's defaults
 * @property {Player[]} players
 * @property {number} current      index into players
 * @property {number} round        1-based; a round = every active player threw once
 * @property {Segment[]} darts     current turn (MISS included)
 * @property {Phase} phase
 * @property {boolean} bust        current turn voided (x01 bust etc.)
 * @property {string[]} winnerIds
 * @property {string | null} decidedBy  game-specific note on how the winner was decided
 * @property {TurnSummary | null} lastTurn
 * @property {Record<string, any>} g    game-specific state, owned by the GameDefinition
 * @property {GameEvent[]} history      applied events, replayed for undo
 */

/**
 * Hooks receive a mutable draft of the state (already cloned by the core)
 * and a context to emit effects / end the turn / finish the game.
 *
 * @typedef {object} TurnContext
 * @property {(fx: Effect) => void} emit
 * @property {(opts?: { bust?: boolean }) => void} endTurn  end the turn now (before the 3rd dart)
 * @property {(winnerIds: string[], decidedBy?: string | null) => void} finish
 * @property {(playerId: string) => void} eliminate
 */

/**
 * @typedef {object} GameView   pure string helpers for the generic game screen
 * @property {(s: GameState) => string} title
 * @property {(s: GameState) => string} roundLabel
 * @property {(p: Player, s: GameState) => string | number} score   big number on the player card
 * @property {(p: Player, s: GameState, isCurrent: boolean) => string} sub
 * @property {(s: GameState) => string} [hint]                        aiming-phase hint line
 * @property {(s: GameState) => string} [turnEndText]                 turn-end line instead of the dart total (Chaos keeps its card hidden)
 * @property {(p: Player, s: GameState) => string} resultScore
 * @property {(s: GameState) => string} [resultNote]
 * @property {(p: Player, s: GameState) => number} [meter]           0..1, drawn as a balloon / gauge on the card
 * @property {boolean} [countsDown]                                  points off are progress (01), not a loss
 * @property {(p: Player, s: GameState) => string} [badge]           short tag on the card (e.g. 💣, 👑)
 * @property {(s: GameState) => string} [banner]                     big line above the cards (target, rule card)
 * @property {(s: GameState) => TargetChip[]} [targets]              instead of a banner: this turn's targets, one chip each
 * @property {(s: GameState) => boolean} [cardUp]                    draws a rule card beside the banner; true = face up
 * @property {(p: Player, s: GameState) => '' | 'glow' | 'tense' | 'danger' | 'down'} [mood]   lasting look of a card: can finish now / about to win / about to blow up / below zero
 * @property {SelectTargetView} [selectTarget]                       touch picker shown in the selectTarget phase
 * @property {(s: GameState) => GameTable} [table]                    grid under the cards (e.g. Cricket marks)
 */

/** @typedef {{ label: string, mark: '' | 'next' | 'hit' | 'miss' }} TargetChip */

/**
 * @typedef {object} BoardDef
 * @property {(p: Player, s: GameState) => number} score   higher is better
 * @property {(s: GameState) => string} [key]               separate boards per variant (e.g. Count Up 4 vs 8 rounds)
 * @property {(s: GameState) => string} [title]
 */

/**
 * @typedef {object} GameTable
 * @property {string[]} columns          header per column (first column is the row label)
 * @property {number} [current]          whose column is highlighted (0 = first after the label); default: the current player's seat
 * @property {{ label: string, cells: string[], closed?: boolean }[]} rows
 */

/**
 * @typedef {object} SelectTargetView
 * @property {(s: GameState) => string} prompt
 * @property {(s: GameState) => { id: string, label: string }[]} options
 * @property {(s: GameState) => string} auto     id picked when nobody chooses in time
 * @property {number} [timeoutMs]
 */

/**
 * @typedef {object} GameDefinition
 * @property {string} id
 * @property {{ zh: string, en: string }} name
 * @property {'classic' | 'battle' | 'arcade' | 'party' | 'skill' | 'custom'} category
 * @property {{ min: number, max: number }} players
 * @property {Record<string, any>} defaults                     option defaults
 * @property {(options: Record<string, any>, playerCount: number) => string | null} [validate]  game-specific option check: an error message, or null
 * @property {(s: GameState) => void} init                      set up s.g and per-player fields
 * @property {(s: GameState, dart: Segment, ctx: TurnContext) => void} onDart
 * @property {(s: GameState, ctx: TurnContext) => void} [onTurnStart]
 * @property {(s: GameState, ctx: TurnContext) => void} [onTurnEnd]
 * @property {(s: GameState, ctx: TurnContext) => void} [onRoundEnd]  after every active player threw; may finish
 * @property {(s: GameState) => number} [roundStart]  seat index that throws first this round (default 0); rotates the order
 * @property {(s: GameState) => boolean} [nextLeg]  asked before the next player steps up: when a leg was just decided, set up the next one and return true (the core restarts at round 1)
 * @property {(s: GameState, ev: GameEvent, ctx: TurnContext) => void} [onEvent]  selectTarget / choice
 * @property {(s: GameState, ms: number, ctx: TurnContext) => void} [onTick]   countdown games only
 * @property {(s: GameState) => Player[]} ranking
 * @property {BoardDef} [board]   leaderboard: games without one only count wins
 * @property {GameView} view
 */

export {};
