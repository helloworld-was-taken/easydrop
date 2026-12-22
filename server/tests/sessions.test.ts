import { describe, expect, it } from 'vitest';
import { SESSION_CODE_ALPHABET, SESSION_CODE_LEN } from '@easydrop/shared';
import { SessionStore, generateSessionCode } from '../src/sessions.ts';

describe('session store', () => {
  it('creates a session with a 6 character code from the unambiguous alphabet', () => {
    const store = new SessionStore();
    const session = store.create(1000, 5_000);

    expect(session.code).toHaveLength(SESSION_CODE_LEN);
    for (const character of session.code) {
      expect(SESSION_CODE_ALPHABET).toContain(character);
    }
  });

  it('sets the expiry from the requested time to live', () => {
    const store = new SessionStore();
    const session = store.create(60_000, 5_000);

    expect(session.createdAt).toBe(5_000);
    expect(session.expiresAt).toBe(65_000);
  });

  it('finds a session by code and does not find an unknown one', () => {
    const store = new SessionStore();
    const session = store.create(1000, 0);

    expect(store.get(session.code)?.code).toBe(session.code);
    expect(store.get('NOPE1')).toBeUndefined();
  });

  it('deletes a session', () => {
    const store = new SessionStore();
    const session = store.create(1000, 0);

    expect(store.delete(session.code)).toBe(true);
    expect(store.get(session.code)).toBeUndefined();
  });

  it('sweeps only the sessions that have expired', () => {
    const store = new SessionStore();
    const expired = store.create(1000, 0);
    const alive = store.create(100_000, 0);

    const removed = store.sweep(5000);

    expect(removed.map((session) => session.code)).toEqual([expired.code]);
    expect(store.get(alive.code)).toBeDefined();
    expect(store.size).toBe(1);
  });

  it('never repeats a code', () => {
    const codes = new Set<string>();
    for (let i = 0; i < 500; i += 1) {
      codes.add(generateSessionCode());
    }
    expect(codes.size).toBe(500);
  });
});
