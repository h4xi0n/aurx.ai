import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ChatUiState } from '../hooks/useAurxChat.js';

const MAX_TEXTAREA_HEIGHT_PX = 140;

function syncTextareaHeight(el: HTMLTextAreaElement): void {
  el.style.height = 'auto';
  const nextHeight = Math.min(el.scrollHeight, MAX_TEXTAREA_HEIGHT_PX);
  el.style.height = nextHeight > 0 ? `${nextHeight}px` : '';
  el.style.overflowY = el.scrollHeight > MAX_TEXTAREA_HEIGHT_PX ? 'auto' : 'hidden';
}

/** Props for {@link ComposerBar}. */
export interface ComposerBarProps {
  uiState: ChatUiState;
  sessionId?: string;
  /** Pre-fills the draft textarea when provided or updated before user input/submission. */
  initialPrompt?: string;
  /** Notifies host when the active draft text changes (user input, session switch, or cleared on send). */
  onDraftChange?: (draft: string) => void;
  onSend: (prompt: string) => void;
  onStop: () => void;
}

export function ComposerBar({
  uiState,
  sessionId,
  initialPrompt,
  onDraftChange,
  onSend,
  onStop,
}: ComposerBarProps) {
  const [value, setValue] = useState(initialPrompt ?? '');
  const [streamingNotice, setStreamingNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const draftsRef = useRef<Record<string, string>>({});
  const activeSessionRef = useRef<string | undefined>(sessionId);
  const pendingInitialRef = useRef<string | undefined>(initialPrompt);
  const lastInitialPromptRef = useRef<string | undefined>(initialPrompt);
  const isStreaming = uiState === 'streaming';

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    syncTextareaHeight(el);
  }, [value]);

  // Recompute textarea height when container width changes (e.g., compact/expand toggle)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth: number | null = null;
    const observer = new ResizeObserver((entries) => {
      const entryWidth = entries[0]?.contentRect?.width ?? el.clientWidth;
      if (lastWidth !== null && entryWidth === lastWidth) return;
      lastWidth = entryWidth;
      syncTextareaHeight(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!isStreaming) {
      setStreamingNotice(null);
    }
  }, [isStreaming]);

  // Hold unconsumed initialPrompt across initial session hydration until user edits or sends
  useEffect(() => {
    if (initialPrompt !== lastInitialPromptRef.current) {
      lastInitialPromptRef.current = initialPrompt;
      if (initialPrompt) {
        pendingInitialRef.current = initialPrompt;
        setValue(initialPrompt);
        if (sessionId) {
          draftsRef.current[sessionId] = initialPrompt;
        }
      }
    }
  }, [initialPrompt, sessionId]);

  useEffect(() => {
    const prevSessionId = activeSessionRef.current;
    if (prevSessionId === sessionId) return;
    activeSessionRef.current = sessionId;
    if (pendingInitialRef.current) {
      const prompt = pendingInitialRef.current;
      pendingInitialRef.current = undefined;
      setValue(prompt);
      if (sessionId) {
        draftsRef.current[sessionId] = prompt;
      }
      setStreamingNotice(null);
      return;
    }
    const nextDraft = sessionId ? draftsRef.current[sessionId] ?? '' : '';
    setValue(nextDraft);
    onDraftChange?.(nextDraft);
    setStreamingNotice(null);
  }, [sessionId]);

  const handleChange = (nextValue: string) => {
    pendingInitialRef.current = undefined;
    setValue(nextValue);
    if (sessionId) {
      draftsRef.current[sessionId] = nextValue;
    }
    onDraftChange?.(nextValue);
  };

  const handleSubmit = () => {
    if (isStreaming) {
      setStreamingNotice('Response in progress — wait for completion or press Stop.');
      return;
    }
    const trimmed = value.trim();
    if (!trimmed) return;
    pendingInitialRef.current = undefined;
    setValue('');
    if (sessionId) {
      delete draftsRef.current[sessionId];
    }
    onDraftChange?.('');
    setStreamingNotice(null);
    onSend(trimmed);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      handleSubmit();
    }
  };

  return (
    <div className="aurx-composer">
      <div className="aurx-composer-inner">
        <textarea
          ref={textareaRef}
          className="aurx-textarea"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask about your knowledge base..."
          aria-label="Message input"
          rows={1}
        />
        {isStreaming ? (
          <button
            type="button"
            className="aurx-btn aurx-touch-target"
            onClick={onStop}
            aria-label="Stop generating"
          >
            Stop
          </button>
        ) : (
          <button
            type="button"
            className="aurx-btn aurx-btn--primary aurx-touch-target"
            onClick={handleSubmit}
            disabled={!value.trim()}
            aria-label="Send message"
          >
            Send
          </button>
        )}
      </div>
      {streamingNotice ? (
        <div className="aurx-composer-status" role="status" aria-live="polite">
          {streamingNotice}
        </div>
      ) : null}
    </div>
  );
}
