import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PendingQueue,
  SessionStore,
  type ChatMessage,
  type ChatSession,
  type PendingPrompt,
} from '@aurx/core';

export function createId(prefix = 'aurx'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function createEmptySession(title = 'New conversation'): ChatSession {
  const now = Date.now();
  return {
    id: createId('sess'),
    title,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export interface UseAurxSessionOptions {
  sessionStore?: SessionStore;
  pendingQueue?: PendingQueue;
}

export interface UseAurxSessionResult {
  sessions: ChatSession[];
  activeSession: ChatSession;
  activeSessionId: string;
  pendingPrompts: PendingPrompt[];
  isLoaded: boolean;
  createSession: () => Promise<ChatSession>;
  selectSession: (id: string) => void;
  deleteSession: (id: string) => Promise<void>;
  setSessionMessages: (
    sessionId: string,
    updater: (prev: ChatMessage[]) => ChatMessage[],
    titleHint?: string
  ) => void;
  enqueuePending: (sessionId: string, prompt: string) => Promise<PendingPrompt>;
  removePending: (id: string) => Promise<void>;
}

/**
 * Manages chat sessions and offline pending prompts backed by `@aurx/core`
 * `SessionStore` and `PendingQueue`.
 */
export function useAurxSession(
  options?: UseAurxSessionOptions
): UseAurxSessionResult {
  const store = useMemo(
    () => options?.sessionStore ?? new SessionStore(),
    [options?.sessionStore]
  );
  const queue = useMemo(
    () => options?.pendingQueue ?? new PendingQueue(),
    [options?.pendingQueue]
  );

  const initialSessionRef = useRef<ChatSession | null>(null);
  if (!initialSessionRef.current) {
    initialSessionRef.current = createEmptySession();
  }

  const [sessions, setSessions] = useState<ChatSession[]>([initialSessionRef.current]);
  const [activeSessionId, setActiveSessionId] = useState<string>(
    initialSessionRef.current.id
  );
  const [pendingPrompts, setPendingPrompts] = useState<PendingPrompt[]>([]);
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function hydrate() {
      const [loadedSessions, loadedPending] = await Promise.all([
        store.listSessions(),
        queue.listPending(),
      ]);
      if (cancelled) return;

      if (loadedSessions.length > 0) {
        setSessions(loadedSessions);
        setActiveSessionId(loadedSessions[0].id);
      } else if (initialSessionRef.current) {
        await store.saveSession(initialSessionRef.current);
      }
      setPendingPrompts((prev) => {
        if (prev.length === 0) return loadedPending;
        const ids = new Set(loadedPending.map((p) => p.id));
        return [...loadedPending, ...prev.filter((p) => !ids.has(p.id))];
      });
      setIsLoaded(true);
    }
    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [store, queue]);

  const activeSession = useMemo(
    () =>
      sessions.find((s) => s.id === activeSessionId) ??
      sessions[0] ??
      initialSessionRef.current!,
    [sessions, activeSessionId]
  );

  const createSession = useCallback(async () => {
    const next = createEmptySession();
    setSessions((prev) => [next, ...prev]);
    setActiveSessionId(next.id);
    await store.saveSession(next);
    return next;
  }, [store]);

  const selectSession = useCallback((id: string) => {
    setActiveSessionId(id);
  }, []);

  const deleteSession = useCallback(
    async (id: string) => {
      await store.deleteSession(id);
      setSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== id);
        if (remaining.length === 0) {
          const fresh = createEmptySession();
          void store.saveSession(fresh);
          setActiveSessionId(fresh.id);
          return [fresh];
        }
        if (activeSessionId === id) {
          setActiveSessionId(remaining[0].id);
        }
        return remaining;
      });
    },
    [activeSessionId, store]
  );

  const setSessionMessages = useCallback(
    (
      sessionId: string,
      updater: (prev: ChatMessage[]) => ChatMessage[],
      titleHint?: string
    ) => {
      setSessions((prev) => {
        const updated = prev.map((session) => {
          if (session.id !== sessionId) return session;
          const nextMessages = updater(session.messages);
          const nextTitle =
            titleHint && session.title === 'New conversation'
              ? titleHint.slice(0, 48)
              : session.title;
          const nextSession: ChatSession = {
            ...session,
            title: nextTitle,
            updatedAt: Date.now(),
            messages: nextMessages,
          };
          void store.saveSession(nextSession);
          return nextSession;
        });
        return [...updated].sort((a, b) => b.updatedAt - a.updatedAt);
      });
    },
    [store]
  );

  const enqueuePending = useCallback(
    async (sessionId: string, prompt: string): Promise<PendingPrompt> => {
      const item: PendingPrompt = {
        id: createId('pend'),
        sessionId,
        prompt,
        createdAt: Date.now(),
      };
      await queue.enqueue(item);
      setPendingPrompts((prev) => [...prev, item]);
      return item;
    },
    [queue]
  );

  const removePending = useCallback(
    async (id: string) => {
      await queue.remove(id);
      setPendingPrompts((prev) => prev.filter((item) => item.id !== id));
    },
    [queue]
  );

  return {
    sessions,
    activeSession,
    activeSessionId: activeSession.id,
    pendingPrompts,
    isLoaded,
    createSession,
    selectSession,
    deleteSession,
    setSessionMessages,
    enqueuePending,
    removePending,
  };
}
