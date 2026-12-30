/**
 * InputManager
 *
 * Polls KeyboardEvent listeners attached to `window` and exposes a snapshot
 * InputState each frame. One-shot keys (C, R, ESC) are true only on the frame
 * they were first pressed, then cleared by `update()`.
 *
 * Validates: Requirements 6.1
 */

export interface InputState {
  /** 1 when W or ArrowUp is held, else 0 */
  throttle: number;
  /** 1 when S or ArrowDown is held, else 0 */
  brake: number;
  /** 1 when A or ArrowLeft is held, else 0 */
  steerLeft: number;
  /** 1 when D or ArrowRight is held, else 0 */
  steerRight: number;
  /** true while Space is held */
  handbrake: boolean;
  /** true while ShiftLeft or ShiftRight is held */
  nitro: boolean;
  /** true only on the frame C was pressed (not held) */
  cameraChange: boolean;
  /** true only on the frame R was pressed (not held) */
  resetVehicle: boolean;
  /** true only on the frame Escape was pressed (not held) */
  pause: boolean;
}

/** Keys that prevent default browser scroll/page behaviour. */
const PREVENT_DEFAULT_KEYS = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

/** One-shot keys: true only on the frame they are first pressed. */
const ONE_SHOT_KEYS = new Set(['KeyC', 'KeyR', 'Escape']);

export class InputManager {
  private static _instance: InputManager | null = null;

  /** Currently held keys (continuous). */
  private _heldKeys: Set<string> = new Set();

  /** Keys pressed this frame (cleared by update()). */
  private _pressedKeys: Set<string> = new Set();

  private _onKeyDown: (e: KeyboardEvent) => void;
  private _onKeyUp: (e: KeyboardEvent) => void;

  private constructor() {
    this._onKeyDown = (e: KeyboardEvent) => {
      if (PREVENT_DEFAULT_KEYS.has(e.code)) {
        e.preventDefault();
      }

      if (ONE_SHOT_KEYS.has(e.code)) {
        // Only register the first press; ignore auto-repeat.
        if (!e.repeat) {
          this._pressedKeys.add(e.code);
        }
      } else {
        this._heldKeys.add(e.code);
      }
    };

    this._onKeyUp = (e: KeyboardEvent) => {
      this._heldKeys.delete(e.code);
    };
  }

  /** Returns the singleton instance. */
  static getInstance(): InputManager {
    if (!InputManager._instance) {
      InputManager._instance = new InputManager();
    }
    return InputManager._instance;
  }

  /**
   * Attaches keydown and keyup listeners to `window`.
   * Safe to call multiple times — listeners are only added once per instance.
   */
  init(): void {
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
  }

  /**
   * Must be called once per frame, **after** reading the state via getState().
   * Clears the one-shot pressed-keys set so each one-shot key fires for exactly
   * one frame.
   */
  update(): void {
    this._pressedKeys.clear();
  }

  /**
   * Returns a snapshot of the current input state computed from held and
   * pressed key sets.
   */
  getState(): InputState {
    return {
      throttle: this._heldKeys.has('KeyW') || this._heldKeys.has('ArrowUp') ? 1 : 0,
      brake: this._heldKeys.has('KeyS') || this._heldKeys.has('ArrowDown') ? 1 : 0,
      steerLeft: this._heldKeys.has('KeyA') || this._heldKeys.has('ArrowLeft') ? 1 : 0,
      steerRight: this._heldKeys.has('KeyD') || this._heldKeys.has('ArrowRight') ? 1 : 0,
      handbrake: this._heldKeys.has('Space'),
      nitro: this._heldKeys.has('ShiftLeft') || this._heldKeys.has('ShiftRight'),
      cameraChange: this._pressedKeys.has('KeyC'),
      resetVehicle: this._pressedKeys.has('KeyR'),
      pause: this._pressedKeys.has('Escape'),
    };
  }

  /**
   * Removes event listeners added by init() and resets internal state.
   * After calling dispose(), call init() again before using the manager.
   */
  dispose(): void {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    this._heldKeys.clear();
    this._pressedKeys.clear();
  }
}
