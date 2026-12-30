/**
 * Unit tests for InputManager
 *
 * Validates: Requirements 6.1
 *
 * The test environment is Node (no real DOM), so we provide a minimal
 * EventTarget-based window mock and exercise the manager's key-mapping,
 * one-shot behaviour, and default-prevention logic.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { InputManager } from './InputManager';

// ---------------------------------------------------------------------------
// Minimal window mock for Node environment
// ---------------------------------------------------------------------------

type Listener = (e: KeyboardEvent) => void;
const listenerMap = new Map<string, Listener[]>();

const mockWindow = {
  addEventListener(type: string, handler: Listener) {
    if (!listenerMap.has(type)) listenerMap.set(type, []);
    listenerMap.get(type)!.push(handler);
  },
  removeEventListener(type: string, handler: Listener) {
    const listeners = listenerMap.get(type);
    if (listeners) {
      const idx = listeners.indexOf(handler);
      if (idx !== -1) listeners.splice(idx, 1);
    }
  },
};

/** Dispatch a synthetic KeyboardEvent through the mock. */
function dispatch(type: 'keydown' | 'keyup', code: string, repeat = false) {
  const event = {
    code,
    repeat,
    preventDefault: vi.fn(),
  } as unknown as KeyboardEvent;
  const listeners = listenerMap.get(type) ?? [];
  listeners.forEach((fn) => fn(event));
  return event as unknown as { preventDefault: ReturnType<typeof vi.fn> };
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

let manager: InputManager;

beforeEach(() => {
  listenerMap.clear();

  // Replace global window with the mock before each test
  vi.stubGlobal('window', mockWindow);

  // Reset the singleton so each test gets a fresh instance
  InputManager['_instance'] = null;

  manager = InputManager.getInstance();
  manager.init();
});

afterEach(() => {
  manager.dispose();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Throttle (W / ArrowUp)
// ---------------------------------------------------------------------------

describe('throttle mapping', () => {
  it('is 1 when W is held', () => {
    dispatch('keydown', 'KeyW');
    expect(manager.getState().throttle).toBe(1);
  });

  it('is 1 when ArrowUp is held', () => {
    dispatch('keydown', 'ArrowUp');
    expect(manager.getState().throttle).toBe(1);
  });

  it('is 0 after W is released', () => {
    dispatch('keydown', 'KeyW');
    dispatch('keyup', 'KeyW');
    expect(manager.getState().throttle).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Brake (S / ArrowDown)
// ---------------------------------------------------------------------------

describe('brake mapping', () => {
  it('is 1 when S is held', () => {
    dispatch('keydown', 'KeyS');
    expect(manager.getState().brake).toBe(1);
  });

  it('is 1 when ArrowDown is held', () => {
    dispatch('keydown', 'ArrowDown');
    expect(manager.getState().brake).toBe(1);
  });

  it('is 0 after S is released', () => {
    dispatch('keydown', 'KeyS');
    dispatch('keyup', 'KeyS');
    expect(manager.getState().brake).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Steer left (A / ArrowLeft)
// ---------------------------------------------------------------------------

describe('steerLeft mapping', () => {
  it('is 1 when A is held', () => {
    dispatch('keydown', 'KeyA');
    expect(manager.getState().steerLeft).toBe(1);
  });

  it('is 1 when ArrowLeft is held', () => {
    dispatch('keydown', 'ArrowLeft');
    expect(manager.getState().steerLeft).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Steer right (D / ArrowRight)
// ---------------------------------------------------------------------------

describe('steerRight mapping', () => {
  it('is 1 when D is held', () => {
    dispatch('keydown', 'KeyD');
    expect(manager.getState().steerRight).toBe(1);
  });

  it('is 1 when ArrowRight is held', () => {
    dispatch('keydown', 'ArrowRight');
    expect(manager.getState().steerRight).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Handbrake (Space)
// ---------------------------------------------------------------------------

describe('handbrake mapping', () => {
  it('is true when Space is held', () => {
    dispatch('keydown', 'Space');
    expect(manager.getState().handbrake).toBe(true);
  });

  it('is false after Space is released', () => {
    dispatch('keydown', 'Space');
    dispatch('keyup', 'Space');
    expect(manager.getState().handbrake).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Nitro (ShiftLeft / ShiftRight)
// ---------------------------------------------------------------------------

describe('nitro mapping', () => {
  it('is true when ShiftLeft is held', () => {
    dispatch('keydown', 'ShiftLeft');
    expect(manager.getState().nitro).toBe(true);
  });

  it('is true when ShiftRight is held', () => {
    dispatch('keydown', 'ShiftRight');
    expect(manager.getState().nitro).toBe(true);
  });

  it('is false after ShiftLeft is released', () => {
    dispatch('keydown', 'ShiftLeft');
    dispatch('keyup', 'ShiftLeft');
    expect(manager.getState().nitro).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// One-shot keys: cameraChange (C), resetVehicle (R), pause (ESC)
// ---------------------------------------------------------------------------

describe('cameraChange one-shot (C)', () => {
  it('is true on the frame C is pressed', () => {
    dispatch('keydown', 'KeyC');
    expect(manager.getState().cameraChange).toBe(true);
  });

  it('is false after update() is called', () => {
    dispatch('keydown', 'KeyC');
    manager.update();
    expect(manager.getState().cameraChange).toBe(false);
  });

  it('is false when C is held without re-pressing (auto-repeat suppressed)', () => {
    dispatch('keydown', 'KeyC', false); // initial press
    manager.update();                   // consume the press
    dispatch('keydown', 'KeyC', true);  // auto-repeat event
    expect(manager.getState().cameraChange).toBe(false);
  });

  it('fires again on a new physical press after update()', () => {
    dispatch('keydown', 'KeyC', false);
    manager.update();
    dispatch('keydown', 'KeyC', false); // new physical press
    expect(manager.getState().cameraChange).toBe(true);
  });
});

describe('resetVehicle one-shot (R)', () => {
  it('is true on the frame R is pressed', () => {
    dispatch('keydown', 'KeyR');
    expect(manager.getState().resetVehicle).toBe(true);
  });

  it('is false after update()', () => {
    dispatch('keydown', 'KeyR');
    manager.update();
    expect(manager.getState().resetVehicle).toBe(false);
  });
});

describe('pause one-shot (ESC)', () => {
  it('is true on the frame Escape is pressed', () => {
    dispatch('keydown', 'Escape');
    expect(manager.getState().pause).toBe(true);
  });

  it('is false after update()', () => {
    dispatch('keydown', 'Escape');
    manager.update();
    expect(manager.getState().pause).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Prevent default on scroll keys
// ---------------------------------------------------------------------------

describe('preventDefault for scroll keys', () => {
  it.each(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])(
    'calls preventDefault for %s',
    (code) => {
      const evt = dispatch('keydown', code);
      expect(evt.preventDefault).toHaveBeenCalledOnce();
    }
  );

  it('does not call preventDefault for non-scroll keys', () => {
    const evt = dispatch('keydown', 'KeyW');
    expect(evt.preventDefault).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// dispose() removes listeners
// ---------------------------------------------------------------------------

describe('dispose()', () => {
  it('stops updating state after dispose()', () => {
    manager.dispose();
    dispatch('keydown', 'KeyW');
    expect(manager.getState().throttle).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

describe('singleton', () => {
  it('getInstance() returns the same object', () => {
    const a = InputManager.getInstance();
    const b = InputManager.getInstance();
    expect(a).toBe(b);
  });
});

// ---------------------------------------------------------------------------
// Default state
// ---------------------------------------------------------------------------

describe('default state', () => {
  it('all fields are off when no keys are pressed', () => {
    const state = manager.getState();
    expect(state.throttle).toBe(0);
    expect(state.brake).toBe(0);
    expect(state.steerLeft).toBe(0);
    expect(state.steerRight).toBe(0);
    expect(state.handbrake).toBe(false);
    expect(state.nitro).toBe(false);
    expect(state.cameraChange).toBe(false);
    expect(state.resetVehicle).toBe(false);
    expect(state.pause).toBe(false);
  });
});
