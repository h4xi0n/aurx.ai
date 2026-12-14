import { useEffect, useRef } from 'react';
import type { ChatMessage, Citation } from '@aurx/core';
import { MessageBubble } from './MessageBubble.js';

export interface MessageListProps {
  messages: ChatMessage[];
  welcomeMessage?: string;
  starterPrompts?: string[];
  onSelectStarterPrompt: (prompt: string) => void;
  onOpenCitation: (citation: Citation) => void;
  onRetry: () => void;
}

export function MessageList({
  messages,
  welcomeMessage,
  starterPrompts,
  onSelectStarterPrompt,
  onOpenCitation,
  onRetry,
}: MessageListProps) {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const prevLastUserMessageIdRef = useRef<string | undefined>(undefined);

  const lastMessage = messages[messages.length - 1];
  const isStreaming = lastMessage?.status === 'streaming';
  const latestErrorId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant' && m.status === 'error')?.id;

  // Re-engage auto-scroll when the thread resets or a new user turn is submitted
  // so assistant token updates don't override a user who scrolled up mid-stream.
  let lastUserMessageId: string | undefined;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') {
      lastUserMessageId = messages[i]?.id;
      break;
    }
  }

  if (messages.length === 0) {
    isNearBottomRef.current = true;
    prevLastUserMessageIdRef.current = undefined;
  } else if (lastUserMessageId !== prevLastUserMessageIdRef.current) {
    prevLastUserMessageIdRef.current = lastUserMessageId;
    isNearBottomRef.current = true;
  }

  const handleScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom <= 80;
  };

  useEffect(() => {
    // Skip initial empty mount and scroll only the internal message container
    // so <AurxChat /> never scrolls ancestor/document containers.
    if (messages.length === 0 || !isNearBottomRef.current) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior =
      isStreaming || prefersReducedMotion ? 'auto' : 'smooth';

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({
        top: container.scrollHeight,
        behavior,
      });
    } else {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length, lastMessage?.content, isStreaming]);

  return (
    <div
      ref={scrollContainerRef}
      onScroll={handleScroll}
      className="aurx-messages"
      role="log"
      aria-label="Conversation"
      tabIndex={0}
      data-testid="aurx-message-list"
    >
      {isStreaming ? (
        <div className="aurx-sr-only" role="status" aria-live="polite">
          Assistant is responding
        </div>
      ) : null}
      <div className="aurx-messages-inner">
        {messages.length === 0 ? (
          welcomeMessage || (starterPrompts && starterPrompts.length > 0) ? (
            <div className="aurx-welcome">
              {welcomeMessage ? <p style={{ margin: 0 }}>{welcomeMessage}</p> : null}
              {starterPrompts && starterPrompts.length > 0 ? (
                <div className="aurx-starter-prompts">
                  {starterPrompts.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="aurx-btn aurx-touch-target"
                      onClick={() => onSelectStarterPrompt(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : (
            <div className="aurx-welcome">
              <p style={{ margin: 0 }}>Ask a question below to start the conversation.</p>
            </div>
          )
        ) : null}

        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            onOpenCitation={onOpenCitation}
            onRetry={
              message.status === 'error' && message.id === latestErrorId ? onRetry : undefined
            }
          />
        ))}
      </div>
    </div>
  );
}
