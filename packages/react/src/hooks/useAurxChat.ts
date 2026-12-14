import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AurxApiClient,
  type AgentStep,
  type ChatMessage,
  type AurxConfig,
  type SSEEvent,
} from '@aurx/core';
import { createId, type UseAurxSessionResult } from './useAurxSession.js';

export type ChatUiState = 'idle' | 'streaming' | 'error' | 'offline_queued';

export interface UseAurxChatOptions {
  config: AurxConfig;
  session: UseAurxSessionResult;
  apiClient?: AurxApiClient;
  viewport: 'desktop' | 'mobile';
}

export interface UseAurxChatResult {
  uiState: ChatUiState;
  isOffline: boolean;
  sendMessage: (prompt: string) => Promise<void>;
  stopStreaming: () => void;
  retryLast: () => Promise<void>;
  retryOfflineQueue: () => Promise<void>;
}

/**
 * Orchestrates RAG streaming, 60 fps `requestAnimationFrame` token batching,
 * `AbortController` cancellation/retry, and offline prompt queueing.
 */
export function useAurxChat(options: UseAurxChatOptions): UseAurxChatResult {
  const { config, session, viewport } = options;

  const client = useMemo(
    () =>
      options.apiClient ??
      new AurxApiClient({
        apiBaseUrl: config.apiBaseUrl,
        timeoutMs: config.timeoutMs,
        authToken: config.authToken,
      }),
    [options.apiClient, config.apiBaseUrl, config.timeoutMs, config.authToken]
  );

  const [uiState, setUiState] = useState<ChatUiState>('idle');
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine === false : false
  );

  const abortRef = useRef<AbortController | null>(null);
  const lastPromptRef = useRef<string | null>(null);
  const tokenBufferRef = useRef<string>('');
  const rafIdRef = useRef<number | null>(null);
  const activeStreamTargetRef = useRef<{
    sessionId: string;
    assistantId: string;
  } | null>(null);

  const flushTokenBuffer = useCallback(() => {
    if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const buffered = tokenBufferRef.current;
    const target = activeStreamTargetRef.current;
    if (!buffered || !target) return;

    tokenBufferRef.current = '';
    session.setSessionMessages(target.sessionId, (prev) =>
      prev.map((msg) =>
        msg.id === target.assistantId
          ? { ...msg, content: msg.content + buffered }
          : msg
      )
    );
  }, [session]);

  const scheduleTokenFlush = useCallback(() => {
    if (rafIdRef.current !== null) return;
    if (typeof requestAnimationFrame === 'function') {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        flushTokenBuffer();
      });
    } else {
      flushTokenBuffer();
    }
  }, [flushTokenBuffer]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const runStream = useCallback(
    async (sessionId: string, trimmedPrompt: string) => {
      const history = session.activeSession.messages
        .filter(
          (m): m is ChatMessage & { role: 'user' | 'assistant' } =>
            m.status === 'complete' &&
            m.content.trim().length > 0 &&
            (m.role === 'user' || m.role === 'assistant')
        )
        .slice(-20)
        .map((m) => ({ role: m.role, content: m.content }));

      const userMessage: ChatMessage = {
        id: createId('msg'),
        role: 'user',
        content: trimmedPrompt,
        status: 'complete',
        createdAt: Date.now(),
      };

      const assistantId = createId('msg');
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        status: 'streaming',
        steps: [],
        citations: [],
        createdAt: Date.now(),
      };

      session.setSessionMessages(
        sessionId,
        (prev) => [...prev, userMessage, assistantMessage],
        trimmedPrompt
      );

      activeStreamTargetRef.current = { sessionId, assistantId };
      tokenBufferRef.current = '';
      const controller = new AbortController();
      abortRef.current = controller;
      setUiState('streaming');

      const handleEvent = (event: SSEEvent) => {
        if (event.event === 'step') {
          const nextStep: AgentStep = {
            id: event.data.stepId,
            type: event.data.type,
            label: event.data.label,
            status: event.data.status,
            detail: event.data.detail,
          };
          session.setSessionMessages(sessionId, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantId) return msg;
              const existing = msg.steps ?? [];
              const idx = existing.findIndex((s) => s.id === nextStep.id);
              const updatedSteps =
                idx >= 0
                  ? existing.map((s, i) => (i === idx ? nextStep : s))
                  : [...existing, nextStep];
              return { ...msg, steps: updatedSteps };
            })
          );
          return;
        }

        if (event.event === 'token') {
          tokenBufferRef.current += event.data.delta;
          scheduleTokenFlush();
          return;
        }

        if (event.event === 'citations') {
          flushTokenBuffer();
          session.setSessionMessages(sessionId, (prev) =>
            prev.map((msg) =>
              msg.id === assistantId
                ? { ...msg, citations: event.data.citations }
                : msg
            )
          );
          return;
        }

        if (event.event === 'retrieval_empty') {
          flushTokenBuffer();
          session.setSessionMessages(sessionId, (prev) =>
            prev.map((msg) =>
              msg.id === assistantId
                ? {
                    ...msg,
                    content: msg.content || event.data.message,
                    status: 'complete',
                  }
                : msg
            )
          );
          config.onTelemetry?.({
            type: 'aurx_retrieval_empty',
            session_id: sessionId,
            threshold: event.data.threshold,
            fallback_shown: true,
          });
          return;
        }

        if (event.event === 'error') {
          flushTokenBuffer();
          session.setSessionMessages(sessionId, (prev) =>
            prev.map((msg) =>
              msg.id === assistantId
                ? {
                    ...msg,
                    status: 'error',
                    errorMessage: event.data.message,
                  }
                : msg
            )
          );
          setUiState('error');
          return;
        }

        if (event.event === 'done') {
          flushTokenBuffer();
          const finalStatus =
            event.data.finishReason === 'error' || event.data.finishReason === 'aborted'
              ? 'error'
              : 'complete';
          session.setSessionMessages(sessionId, (prev) =>
            prev.map((msg) => {
              if (msg.id !== assistantId) return msg;
              const completedSteps = (msg.steps ?? []).map((step) =>
                step.status === 'running' ? { ...step, status: 'done' as const } : step
              );
              return {
                ...msg,
                status: msg.status === 'error' ? 'error' : finalStatus,
                steps: completedSteps,
                errorMessage:
                  event.data.finishReason === 'aborted'
                    ? msg.errorMessage ?? 'Response stopped.'
                    : msg.errorMessage,
              };
            })
          );
          setUiState((prev) => (prev === 'error' ? 'error' : 'idle'));
        }
      };

      try {
        await client.streamChat(
          {
            sessionId,
            message: trimmedPrompt,
            history,
            topK: config.topK,
            minScore: config.minConfidence,
            provider: config.modelProvider,
            audience: config.audience,
          },
          {
            onEvent: handleEvent,
            signal: controller.signal,
            timeoutMs: config.timeoutMs,
          }
        );
        flushTokenBuffer();
        session.setSessionMessages(sessionId, (prev) =>
          prev.map((msg) =>
            msg.id === assistantId && msg.status === 'streaming'
              ? { ...msg, status: 'complete' }
              : msg
          )
        );
        setUiState((prev) => (prev === 'streaming' ? 'idle' : prev));
      } catch (err) {
        flushTokenBuffer();
        const isAbort =
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError') ||
          (err instanceof DOMException && err.name === 'TimeoutError');
        const message = isAbort
          ? 'Generation stopped or timed out.'
          : err instanceof Error
            ? err.message
            : 'Failed to stream response.';

        session.setSessionMessages(sessionId, (prev) =>
          prev.map((msg) =>
            msg.id === assistantId
              ? { ...msg, status: 'error', errorMessage: message }
              : msg
          )
        );
        setUiState('error');
      } finally {
        activeStreamTargetRef.current = null;
        abortRef.current = null;
      }
    },
    [client, config, flushTokenBuffer, scheduleTokenFlush, session]
  );

  const sendMessage = useCallback(
    async (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed) return;

      const sessionId = session.activeSessionId;
      lastPromptRef.current = trimmed;

      const offlineNow =
        typeof navigator !== 'undefined' && navigator.onLine === false;

      if (offlineNow) {
        setIsOffline(true);
        await session.enqueuePending(sessionId, trimmed);
        const queuedMessage: ChatMessage = {
          id: createId('msg'),
          role: 'user',
          content: trimmed,
          status: 'queued',
          createdAt: Date.now(),
        };
        session.setSessionMessages(
          sessionId,
          (prev) => [...prev, queuedMessage],
          trimmed
        );
        setUiState('offline_queued');
        config.onTelemetry?.({
          type: 'aurx_query_submitted',
          session_id: sessionId,
          viewport,
          has_attachments: false,
          offline_queued: true,
        });
        return;
      }

      config.onTelemetry?.({
        type: 'aurx_query_submitted',
        session_id: sessionId,
        viewport,
        has_attachments: false,
        offline_queued: false,
      });

      await runStream(sessionId, trimmed);
    },
    [config, runStream, session, viewport]
  );

  const stopStreaming = useCallback(() => {
    abortRef.current?.abort(new DOMException('Stopped by user', 'AbortError'));
  }, []);

  const retryLast = useCallback(async () => {
    const prompt = lastPromptRef.current;
    if (!prompt) return;
    await runStream(session.activeSessionId, prompt);
  }, [runStream, session.activeSessionId]);

  const retryOfflineQueue = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsOffline(true);
      return;
    }
    setIsOffline(false);
    const pending = [...session.pendingPrompts];
    for (const item of pending) {
      await session.removePending(item.id);
      await runStream(item.sessionId, item.prompt);
    }
    if (pending.length > 0) {
      setUiState('idle');
    }
  }, [runStream, session]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => {
      setIsOffline(false);
    };
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return {
    uiState,
    isOffline,
    sendMessage,
    stopStreaming,
    retryLast,
    retryOfflineQueue,
  };
}
