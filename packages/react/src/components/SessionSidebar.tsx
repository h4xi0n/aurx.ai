import { useEffect, useRef, useState } from 'react';
import type { ChatSession } from '@aurx/core';
import { useFocusTrap } from '../hooks/useFocusTrap.js';

export interface SessionSidebarProps {
  sessions: ChatSession[];
  activeSessionId: string;
  isDesktop: boolean;
  isOpen: boolean;
  onClose: () => void;
  onSelectSession: (id: string) => void;
  onCreateSession: () => void;
  onDeleteSession: (id: string) => void;
}

export function SessionSidebar({
  sessions,
  activeSessionId,
  isDesktop,
  isOpen,
  onClose,
  onSelectSession,
  onCreateSession,
  onDeleteSession,
}: SessionSidebarProps) {
  const drawerRef = useRef<HTMLElement | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const isDrawerMode = !isDesktop && isOpen;

  useFocusTrap(drawerRef, isDrawerMode, onClose);

  useEffect(() => {
    if (!confirmDeleteId) return;
    const timer = setTimeout(() => setConfirmDeleteId(null), 4000);
    return () => clearTimeout(timer);
  }, [confirmDeleteId]);

  useEffect(() => {
    if (!isOpen) setConfirmDeleteId(null);
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const content = (
    <aside
      ref={drawerRef}
      className={
        isDrawerMode ? 'aurx-sidebar aurx-sidebar--drawer' : 'aurx-sidebar'
      }
      role={isDrawerMode ? 'dialog' : undefined}
      aria-modal={isDrawerMode ? true : undefined}
      aria-label="Chat history"
      data-testid="aurx-session-sidebar"
    >
      <div className="aurx-sidebar-header">
        <button
          type="button"
          className="aurx-btn aurx-btn--primary aurx-touch-target"
          onClick={() => {
            onCreateSession();
            if (isDrawerMode) onClose();
          }}
        >
          + New chat
        </button>
        {isDrawerMode ? (
          <button
            type="button"
            className="aurx-btn aurx-btn--ghost aurx-touch-target"
            onClick={onClose}
            aria-label="Close chat history"
          >
            ✕
          </button>
        ) : null}
      </div>

      <div className="aurx-sidebar-list" role="list">
        {sessions.map((session) => {
          const isActive = session.id === activeSessionId;
          return (
            <div key={session.id} className="aurx-session-item" role="listitem">
              <button
                type="button"
                className={`aurx-btn aurx-session-btn aurx-touch-target ${
                  isActive ? 'aurx-session-btn--active' : ''
                }`}
                onClick={() => {
                  onSelectSession(session.id);
                  if (isDrawerMode) onClose();
                }}
                aria-current={isActive ? 'page' : undefined}
              >
                {session.title || 'New conversation'}
              </button>
              {confirmDeleteId === session.id ? (
                <div style={{ display: 'inline-flex', gap: '4px' }}>
                  <button
                    type="button"
                    className="aurx-btn aurx-btn--danger aurx-touch-target"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onDeleteSession(session.id);
                    }}
                    aria-label={`Confirm delete conversation ${session.title || 'New conversation'}`}
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    className="aurx-btn aurx-btn--ghost aurx-touch-target"
                    onClick={() => setConfirmDeleteId(null)}
                    aria-label="Cancel delete"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="aurx-btn aurx-btn--ghost aurx-touch-target"
                  onClick={() => setConfirmDeleteId(session.id)}
                  aria-label={`Delete conversation ${session.title || 'New conversation'}`}
                >
                  🗑
                </button>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );

  if (isDrawerMode) {
    return (
      <div
        className="aurx-drawer-backdrop"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {content}
      </div>
    );
  }

  return content;
}
