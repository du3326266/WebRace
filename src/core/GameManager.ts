/**
 * GameManager — central game-state machine and event bus.
 *
 * Requirements: 1.3
 */

// ---------------------------------------------------------------------------
// GameState enum
// ---------------------------------------------------------------------------

export enum GameState {
  MENU = 'MENU',
  LOADING = 'LOADING',
  COUNTDOWN = 'COUNTDOWN',
  RACING = 'RACING',
  PAUSED = 'PAUSED',
  RESULTS = 'RESULTS',
}

// ---------------------------------------------------------------------------
// Valid state-transition guard table
// ---------------------------------------------------------------------------

const VALID_TRANSITIONS: Map<GameState, Set<GameState>> = new Map<GameState, Set<GameState>>([
  [GameState.MENU,      new Set<GameState>([GameState.LOADING])],
  [GameState.LOADING,   new Set<GameState>([GameState.COUNTDOWN])],
  [GameState.COUNTDOWN, new Set<GameState>([GameState.RACING])],
  [GameState.RACING,    new Set<GameState>([GameState.PAUSED, GameState.RESULTS])],
  [GameState.PAUSED,    new Set<GameState>([GameState.RACING, GameState.MENU])],
  [GameState.RESULTS,   new Set<GameState>([GameState.MENU, GameState.LOADING])],
]);

// ---------------------------------------------------------------------------
// Typed event bus
// ---------------------------------------------------------------------------

type EventHandler = (payload: unknown) => void;

class EventBus {
  private readonly _handlers: Map<string, Set<EventHandler>> = new Map();

  /** Subscribe to an event. Returns an unsubscribe function. */
  on(event: string, handler: EventHandler): () => void {
    if (!this._handlers.has(event)) {
      this._handlers.set(event, new Set());
    }
    this._handlers.get(event)!.add(handler);
    return () => {
      this._handlers.get(event)?.delete(handler);
    };
  }

  /** Publish an event to all registered handlers. */
  emit(event: string, payload?: unknown): void {
    const handlers = this._handlers.get(event);
    if (handlers) {
      for (const handler of handlers) {
        handler(payload);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Well-known event name constants
// ---------------------------------------------------------------------------

export const GAME_EVENTS = {
  RACE_START:          'RACE_START',
  RACE_COMPLETE:       'RACE_COMPLETE',
  RACE_PAUSE:          'RACE_PAUSE',
  RACE_RESUME:         'RACE_RESUME',
  RACE_RESTART:        'RACE_RESTART',
  RETURN_TO_MENU:      'RETURN_TO_MENU',
  ASSET_LOAD_PROGRESS: 'ASSET_LOAD_PROGRESS',
  CHECKPOINT_CROSSED:  'CHECKPOINT_CROSSED',
  LAP_COMPLETE:        'LAP_COMPLETE',
  NITRO_ACTIVATE:      'NITRO_ACTIVATE',
  VEHICLE_COLLISION:   'VEHICLE_COLLISION',
  VEHICLE_RESET:       'VEHICLE_RESET',
} as const;

export type GameEventName = (typeof GAME_EVENTS)[keyof typeof GAME_EVENTS];

// ---------------------------------------------------------------------------
// GameManager — singleton
// ---------------------------------------------------------------------------

export class GameManager {
  private static _instance: GameManager | null = null;

  private _state: GameState = GameState.MENU;
  private readonly _bus: EventBus = new EventBus();

  private constructor() {}

  /** Returns the shared singleton instance. */
  static getInstance(): GameManager {
    if (!GameManager._instance) {
      GameManager._instance = new GameManager();
    }
    return GameManager._instance;
  }

  /**
   * Resets the singleton — intended for testing only.
   * @internal
   */
  static _resetInstance(): void {
    GameManager._instance = null;
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  /** Current game state (read-only from outside). */
  get state(): GameState {
    return this._state;
  }

  /**
   * Attempts a state transition.
   * Throws a `RangeError` if the transition is not in the guard table.
   */
  transition(newState: GameState): void {
    const allowed = VALID_TRANSITIONS.get(this._state);
    if (!allowed || !allowed.has(newState)) {
      throw new RangeError(
        `Illegal state transition: ${this._state} → ${newState}`,
      );
    }
    this._state = newState;
  }

  // -------------------------------------------------------------------------
  // Event bus delegation
  // -------------------------------------------------------------------------

  emit(event: string, payload?: unknown): void {
    this._bus.emit(event, payload);
  }

  on(event: string, handler: (payload: unknown) => void): () => void {
    return this._bus.on(event, handler);
  }

  // -------------------------------------------------------------------------
  // Convenience transition methods
  // -------------------------------------------------------------------------

  /** MENU → LOADING */
  startLoading(): void {
    this.transition(GameState.LOADING);
  }

  /** LOADING → COUNTDOWN */
  startCountdown(): void {
    this.transition(GameState.COUNTDOWN);
  }

  /** COUNTDOWN → RACING */
  startRacing(): void {
    this.transition(GameState.RACING);
    this.emit(GAME_EVENTS.RACE_START);
  }

  /** RACING → PAUSED */
  pauseRace(): void {
    this.transition(GameState.PAUSED);
    this.emit(GAME_EVENTS.RACE_PAUSE);
  }

  /** PAUSED → RACING */
  resumeRace(): void {
    this.transition(GameState.RACING);
    this.emit(GAME_EVENTS.RACE_RESUME);
  }

  /** RACING → RESULTS */
  endRace(): void {
    this.transition(GameState.RESULTS);
    this.emit(GAME_EVENTS.RACE_COMPLETE);
  }

  /** RESULTS → LOADING  (restart: reload assets then countdown again) */
  restartRace(): void {
    this.transition(GameState.LOADING);
    this.emit(GAME_EVENTS.RACE_RESTART);
  }

  /** RESULTS → MENU  or  PAUSED → MENU */
  returnToMenu(): void {
    this.transition(GameState.MENU);
    this.emit(GAME_EVENTS.RETURN_TO_MENU);
  }
}
