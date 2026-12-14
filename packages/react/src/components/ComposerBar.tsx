import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { ChatUiState } from '../hooks/useAurxChat.js';

/** Props for {@link ComposerBar}. */
export interface ComposerBarProps {
  uiState: ChatUiState;
  sessionId?: string;
  /** Pre-fills the draft textarea when provided or updated before user input/submission. */
  initialPrompt?: string;
  onSend: (prompt: string) => void;
  onStop: () => void;
}

export function ComposerBar({
  uiState,
  sessionId,
  initialPrompt,
  onSend,
  onStop,
}: ComposerBarProps) {
  const [value, setValue] = useState(initialPrompt ?? '');
  const [streamingNotice, setStreamingNotice] = useState<string | null>(null);
  const draftsRef = useRef<Record<string, string>>({});
  const activeSessionRef = useRef<string | undefined>(sessionId);
  const pendingInitialRef = useRef<string | undefined>(initialPrompt);
  const isStreaming = uiState === 'streaming';

  useEffect(() => {
    if (!isStreaming) {
      setStreamingNotice(null);
    }
  }, [isStreaming]);

  // Hold unconsumed initialPrompt across initial session hydration until user edits or sends
  useEffect(() => {
    if (initialPrompt && initialPrompt !== pendingInitialRef.current) {
      pendingInitialRef.current = initialPrompt;
      setValue(initialPrompt);
      if (sessionId) {
        draftsRef.current[sessionId] = initialPrompt;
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
    setValue(sessionId ? draftsRef.current[sessionId] ?? '' : '');
    setStreamingNotice(null);
  }, [sessionId]);

  const handleChange = (nextValue: string) => {
    pendingInitialRef.current = undefined;
    setValue(nextValue);
    if (sessionId) {
      draftsRef.current[sessionId] = nextValue;
    }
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
          className="aurx-textarea"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask anything about your knowledge base..."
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
