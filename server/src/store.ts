import type { StoredSession } from './types.js';

const sessions = new Map<string, StoredSession>();

export function saveSession(sessionId: string, stored: StoredSession): void {
  sessions.set(sessionId, stored);
}

export function getSession(sessionId: string): StoredSession | undefined {
  return sessions.get(sessionId);
}

export function getLatestSession(): StoredSession | undefined {
  let latest: StoredSession | undefined;
  for (const stored of sessions.values()) {
    if (!latest || stored.session.timestamp > latest.session.timestamp) {
      latest = stored;
    }
  }
  return latest;
}

export function listSessions(): Array<{ sessionId: string; timestamp: string; pageTitle: string }> {
  return Array.from(sessions.values())
    .sort((a, b) => (a.session.timestamp > b.session.timestamp ? -1 : 1))
    .map((stored) => ({
      sessionId: stored.session.sessionId,
      timestamp: stored.session.timestamp,
      pageTitle: stored.session.pageTitle,
    }));
}

export function markConsumed(sessionId: string): void {
  const stored = sessions.get(sessionId);
  if (stored) {
    stored.consumed = true;
  }
}

export function deleteSession(sessionId: string): void {
  sessions.delete(sessionId);
}
