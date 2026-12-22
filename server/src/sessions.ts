import { randomInt } from 'node:crypto';
import { SESSION_CODE_ALPHABET, SESSION_CODE_LEN } from '@easydrop/shared';

export interface Session {
  /** Short code a human types to join. */
  code: string;
  createdAt: number;
  expiresAt: number;
}

/**
 * Sessions as they exist in Phase 1: in memory only, lost on restart. Phase 2
 * moves them into SQLite; nothing else in the code has to change.
 */
export class SessionStore {
  private readonly sessions = new Map<string, Session>();

  /** Create a session with a random, unambiguous code. */
  create(ttlMs: number, now: number = Date.now()): Session {
    let code = generateSessionCode();
    while (this.sessions.has(code)) {
      code = generateSessionCode();
    }
    const session: Session = { code, createdAt: now, expiresAt: now + ttlMs };
    this.sessions.set(code, session);
    return session;
  }

  get(code: string): Session | undefined {
    return this.sessions.get(code);
  }

  delete(code: string): boolean {
    return this.sessions.delete(code);
  }

  /** Remove every session whose expiry has passed. Returns the removed ones. */
  sweep(now: number = Date.now()): Session[] {
    const removed: Session[] = [];
    for (const [code, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(code);
        removed.push(session);
      }
    }
    return removed;
  }

  get size(): number {
    return this.sessions.size;
  }
}

/**
 * A 6 character code from the unambiguous alphabet. `randomInt` is
 * cryptographically secure; `Math.random` is never used anywhere in this
 * project.
 */
export function generateSessionCode(): string {
  let code = '';
  for (let i = 0; i < SESSION_CODE_LEN; i += 1) {
    code += SESSION_CODE_ALPHABET[randomInt(SESSION_CODE_ALPHABET.length)];
  }
  return code;
}
