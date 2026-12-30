/**
 * Unit tests for GameManager state machine and event bus.
 *
 * Validates: Requirements 1.3, 14.1
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GameManager, GameState, GAME_EVENTS } from './GameManager';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Returns a fresh singleton before each test. */
function gm(): GameManager {
  return GameManager.getInstance();
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

beforeEach(() => {
  GameManager._resetInstance();
});

// ---------------------------------------------------------------------------
// Valid state transitions
// ---------------------------------------------------------------------------

describe('valid state transitions', () => {
  it('MENU → LOADING via startLoading()', () => {
    expect(() => gm().startLoading()).not.toThrow();
    expect(gm().state).toBe(GameState.LOADING);
  });

  it('LOADING → COUNTDOWN via startCountdown()', () => {
    gm().startLoading();
    expect(() => gm().startCountdown()).not.toThrow();
    expect(gm().state).toBe(GameState.COUNTDOWN);
  });

  it('COUNTDOWN → RACING via startRacing()', () => {
    gm().startLoading();
    gm().startCountdown();
    expect(() => gm().startRacing()).not.toThrow();
    expect(gm().state).toBe(GameState.RACING);
  });

  it('RACING → PAUSED via pauseRace()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    expect(() => gm().pauseRace()).not.toThrow();
    expect(gm().state).toBe(GameState.PAUSED);
  });

  it('PAUSED → RACING via resumeRace()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().pauseRace();
    expect(() => gm().resumeRace()).not.toThrow();
    expect(gm().state).toBe(GameState.RACING);
  });

  it('RACING → RESULTS via endRace()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    expect(() => gm().endRace()).not.toThrow();
    expect(gm().state).toBe(GameState.RESULTS);
  });

  it('RESULTS → MENU via returnToMenu()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    expect(() => gm().returnToMenu()).not.toThrow();
    expect(gm().state).toBe(GameState.MENU);
  });

  it('RESULTS → LOADING via restartRace()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    expect(() => gm().restartRace()).not.toThrow();
    expect(gm().state).toBe(GameState.LOADING);
  });

  it('PAUSED → MENU via returnToMenu()', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().pauseRace();
    expect(() => gm().returnToMenu()).not.toThrow();
    expect(gm().state).toBe(GameState.MENU);
  });
});

// ---------------------------------------------------------------------------
// Invalid state transitions (must throw RangeError)
// ---------------------------------------------------------------------------

describe('invalid state transitions', () => {
  it('MENU → RACING directly throws', () => {
    expect(() => gm().transition(GameState.RACING)).toThrow(RangeError);
  });

  it('MENU → RESULTS directly throws', () => {
    expect(() => gm().transition(GameState.RESULTS)).toThrow(RangeError);
  });

  it('LOADING → RACING skipping COUNTDOWN throws', () => {
    gm().startLoading();
    expect(() => gm().transition(GameState.RACING)).toThrow(RangeError);
  });

  it('RACING → LOADING directly throws', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    expect(() => gm().transition(GameState.LOADING)).toThrow(RangeError);
  });

  it('COUNTDOWN → PAUSED throws', () => {
    gm().startLoading();
    gm().startCountdown();
    expect(() => gm().transition(GameState.PAUSED)).toThrow(RangeError);
  });

  it('RESULTS → COUNTDOWN throws', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    expect(() => gm().transition(GameState.COUNTDOWN)).toThrow(RangeError);
  });
});

// ---------------------------------------------------------------------------
// Event bus
// ---------------------------------------------------------------------------

describe('event bus', () => {
  it('on handler is called when matching event is emitted', () => {
    const handler = vi.fn();
    gm().on('TEST_EVENT', handler);
    gm().emit('TEST_EVENT');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('on handler with different event is NOT triggered', () => {
    const handler = vi.fn();
    gm().on('EVENT_A', handler);
    gm().emit('EVENT_B');
    expect(handler).not.toHaveBeenCalled();
  });

  it('unsubscribe function stops further handler calls', () => {
    const handler = vi.fn();
    const off = gm().on('TEST_EVENT', handler);
    gm().emit('TEST_EVENT');
    off();
    gm().emit('TEST_EVENT');
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('multiple handlers for the same event all fire', () => {
    const h1 = vi.fn();
    const h2 = vi.fn();
    const h3 = vi.fn();
    gm().on('MULTI', h1);
    gm().on('MULTI', h2);
    gm().on('MULTI', h3);
    gm().emit('MULTI');
    expect(h1).toHaveBeenCalledTimes(1);
    expect(h2).toHaveBeenCalledTimes(1);
    expect(h3).toHaveBeenCalledTimes(1);
  });

  it('emit with no payload delivers undefined to handler', () => {
    const handler = vi.fn();
    gm().on('NO_PAYLOAD', handler);
    gm().emit('NO_PAYLOAD');
    expect(handler).toHaveBeenCalledWith(undefined);
  });

  it('emit with payload delivers it to handler', () => {
    const handler = vi.fn();
    gm().on('WITH_PAYLOAD', handler);
    gm().emit('WITH_PAYLOAD', { score: 42 });
    expect(handler).toHaveBeenCalledWith({ score: 42 });
  });
});

// ---------------------------------------------------------------------------
// Convenience method state assertions
// ---------------------------------------------------------------------------

describe('convenience method state assertions', () => {
  it('after startLoading(), state is LOADING', () => {
    gm().startLoading();
    expect(gm().state).toBe(GameState.LOADING);
  });

  it('full chain MENU→LOADING→COUNTDOWN→RACING leaves state as RACING', () => {
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    expect(gm().state).toBe(GameState.RACING);
  });
});

// ---------------------------------------------------------------------------
// Singleton behaviour
// ---------------------------------------------------------------------------

describe('singleton', () => {
  it('getInstance returns the same instance every call', () => {
    const a = GameManager.getInstance();
    const b = GameManager.getInstance();
    expect(a).toBe(b);
  });

  it('_resetInstance produces a fresh instance with MENU state', () => {
    gm().startLoading();
    expect(gm().state).toBe(GameState.LOADING);
    GameManager._resetInstance();
    expect(gm().state).toBe(GameState.MENU);
  });
});

// ---------------------------------------------------------------------------
// GAME_EVENTS constants emitted by convenience methods
// ---------------------------------------------------------------------------

describe('convenience methods emit correct GAME_EVENTS', () => {
  it('startRacing emits RACE_START', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RACE_START, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('pauseRace emits RACE_PAUSE', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RACE_PAUSE, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().pauseRace();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('resumeRace emits RACE_RESUME', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RACE_RESUME, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().pauseRace();
    gm().resumeRace();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('endRace emits RACE_COMPLETE', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RACE_COMPLETE, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('restartRace emits RACE_RESTART', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RACE_RESTART, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    gm().restartRace();
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returnToMenu emits RETURN_TO_MENU', () => {
    const handler = vi.fn();
    gm().on(GAME_EVENTS.RETURN_TO_MENU, handler);
    gm().startLoading();
    gm().startCountdown();
    gm().startRacing();
    gm().endRace();
    gm().returnToMenu();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
