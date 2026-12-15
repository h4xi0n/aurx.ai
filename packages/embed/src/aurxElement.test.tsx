import { act, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  AurxApiClient,
  MemoryKeyValueBackend,
  PendingQueue,
  SessionStore,
} from '@aurx/core';
import { AURX_ALL_CSS } from '@aurx/react';
import { Aurx, AurxChatElement, registerAurxElement } from './index.js';

function createTestDeps() {
  return {
    apiClient: new AurxApiClient({ fetchImpl: vi.fn() }),
    sessionStore: new SessionStore(new MemoryKeyValueBackend()),
    pendingQueue: new PendingQueue(new MemoryKeyValueBackend()),
  };
}

describe('#15 @aurx/embed <aurx-chat> & Aurx.init()', () => {
  it('auto-registers <aurx-chat> safely and guards duplicate registration', () => {
    expect(customElements.get('aurx-chat')).toBe(AurxChatElement);
    expect(() => registerAurxElement()).not.toThrow();
  });

  it('attaches open ShadowRoot, injects scoped styles, and renders valid attribute config inside Shadow DOM', async () => {
    const deps = createTestDeps();
    const el = document.createElement('aurx-chat') as AurxChatElement;
    el.apiClient = deps.apiClient;
    el.sessionStore = deps.sessionStore;
    el.pendingQueue = deps.pendingQueue;
    el.setAttribute('title', 'Aurx Embedded');
    el.setAttribute('theme', 'dark');
    el.setAttribute('endpoint', '/api/v1');
    el.setAttribute('domain-preset', 'healthcare');
    el.setAttribute('audience', 'staff');
    el.setAttribute('auth-token', 'demo-token');

    await act(async () => {
      document.body.appendChild(el);
    });

    expect(el.shadowRoot).not.toBeNull();
    expect(el.shadowRoot?.mode).toBe('open');

    const styleEl = el.shadowRoot?.querySelector('style[data-aurx-styles="true"]');
    expect(styleEl).not.toBeNull();
    expect(styleEl?.textContent).toContain(AURX_ALL_CSS);

    // Scoped styles stay inside Shadow DOM and do not leak to document.head
    expect(document.head.querySelector('style[data-aurx-styles="true"]')).toBeNull();

    await waitFor(() => {
      const chatRoot = el.shadowRoot?.querySelector('[data-testid="aurx-chat-root"]');
      expect(chatRoot).not.toBeNull();
      expect(chatRoot?.getAttribute('data-aurx-theme')).toBe('dark');
      expect(el.shadowRoot?.textContent).toContain('Aurx Embedded');
    });

    // Host light DOM remains isolated from internal chat nodes
    expect(document.body.querySelector('[data-testid="aurx-chat-root"]')).toBeNull();

    await act(async () => {
      el.destroy();
    });
    expect(document.body.contains(el)).toBe(false);
  });

  it('renders sanitized AurxErrorCard inside Shadow DOM when config is invalid', async () => {
    const deps = createTestDeps();
    const el = document.createElement('aurx-chat') as AurxChatElement;
    el.apiClient = deps.apiClient;
    el.sessionStore = deps.sessionStore;
    el.pendingQueue = deps.pendingQueue;
    el.config = {
      agentName: '',
      modelProvider: 'sk-1234567890abcdefghijklmnop',
      knowledgeSources: [],
      theme: 'light',
    };

    await act(async () => {
      document.body.appendChild(el);
    });

    await waitFor(() => {
      const errorCard = el.shadowRoot?.querySelector('[role="alert"]');
      expect(errorCard).not.toBeNull();
      expect(errorCard?.textContent).not.toContain('sk-1234567890abcdefghijklmnop');
    });

    await act(async () => {
      el.destroy();
    });
  });

  it('mounts, updates, and destroys via Aurx.init()', async () => {
    const host = document.createElement('div');
    host.id = 'aurx-mount-target';
    document.body.appendChild(host);

    const deps = createTestDeps();
    const onTelemetry = vi.fn();

    let instance!: ReturnType<typeof Aurx.init>;
    await act(async () => {
      instance = Aurx.init(
        {
          agentName: 'Init Widget',
          modelProvider: 'mock',
          knowledgeSources: [],
          theme: 'light',
          welcomeMessage: 'Hello from Aurx.init',
          onTelemetry,
        },
        '#aurx-mount-target',
        deps
      );
    });

    await waitFor(() => {
      expect(instance.element.shadowRoot?.textContent).toContain('Init Widget');
      expect(instance.element.shadowRoot?.textContent).toContain('Hello from Aurx.init');
    });

    expect(onTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aurx_sdk_initialized',
        theme: 'light',
        status: 'success',
      })
    );

    await act(async () => {
      instance.update({
        agentName: 'Updated Widget',
        modelProvider: 'mock',
        knowledgeSources: [],
        theme: 'dark',
      });
    });

    await waitFor(() => {
      expect(instance.element.shadowRoot?.textContent).toContain('Updated Widget');
      const root = instance.element.shadowRoot?.querySelector('[data-testid="aurx-chat-root"]');
      expect(root?.getAttribute('data-aurx-theme')).toBe('dark');
    });

    await act(async () => {
      instance.destroy();
    });
    expect(host.querySelector('aurx-chat')).toBeNull();
  });

  it('includes scroll containment rules and system theme tokens in synced AURX_ALL_CSS', () => {
    expect(AURX_ALL_CSS).toContain('overscroll-behavior-y: contain');
    expect(AURX_ALL_CSS).toContain('min-height: 0');
    expect(AURX_ALL_CSS).toContain("data-aurx-theme='system'");
    expect(AURX_ALL_CSS).toContain('@media (prefers-color-scheme: dark)');
  });

  it('forwards compact attribute to <AurxChat compact /> inside Shadow DOM', async () => {
    const deps = createTestDeps();
    const el = document.createElement('aurx-chat') as AurxChatElement;
    el.apiClient = deps.apiClient;
    el.sessionStore = deps.sessionStore;
    el.pendingQueue = deps.pendingQueue;
    el.setAttribute('compact', '');

    await act(async () => {
      document.body.appendChild(el);
    });

    await waitFor(() => {
      const root = el.shadowRoot?.querySelector('[data-testid="aurx-chat-root"]');
      expect(root?.getAttribute('data-viewport')).toBe('mobile');
    });

    await act(async () => {
      el.destroy();
    });
  });

  it('handles hide-header attribute coercion and live toggling in Shadow DOM', async () => {
    const deps = createTestDeps();
    const el = document.createElement('aurx-chat') as AurxChatElement;
    el.apiClient = deps.apiClient;
    el.sessionStore = deps.sessionStore;
    el.pendingQueue = deps.pendingQueue;
    el.setAttribute('hide-header', '');

    await act(async () => {
      document.body.appendChild(el);
    });

    await waitFor(() => {
      expect(el.shadowRoot?.querySelector('[data-testid="aurx-chat-root"]')).not.toBeNull();
      expect(el.shadowRoot?.querySelector('.aurx-header')).toBeNull();
    });

    await act(async () => {
      el.setAttribute('hide-header', 'false');
    });

    await waitFor(() => {
      expect(el.shadowRoot?.querySelector('.aurx-header')).not.toBeNull();
    });

    await act(async () => {
      el.setAttribute('hide-header', 'true');
    });

    await waitFor(() => {
      expect(el.shadowRoot?.querySelector('.aurx-header')).toBeNull();
    });

    await act(async () => {
      el.removeAttribute('hide-header');
    });

    await waitFor(() => {
      expect(el.shadowRoot?.querySelector('.aurx-header')).not.toBeNull();
    });

    await act(async () => {
      el.destroy();
    });
  });
});
