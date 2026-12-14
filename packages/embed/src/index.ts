import type { AurxApiClient, PendingQueue, SessionStore } from '@aurx/core';
import { AurxChatElement, registerAurxElement } from './aurxElement.js';

export { AurxChatElement, registerAurxElement } from './aurxElement.js';

/**
 * Optional dependency overrides for {@link Aurx.init}.
 */
export interface AurxInitOptions {
  apiClient?: AurxApiClient;
  sessionStore?: SessionStore;
  pendingQueue?: PendingQueue;
}

/**
 * Imperative handle returned by {@link Aurx.init} for updating config or unmounting.
 */
export interface AurxInstance {
  element: AurxChatElement;
  update: (config: unknown) => void;
  destroy: () => void;
}

registerAurxElement();

/**
 * Imperative mount helper for embedding `<aurx-chat>` in any DOM or vanilla JS host.
 */
export const Aurx = {
  init(
    config: unknown,
    target?: string | HTMLElement,
    options?: AurxInitOptions
  ): AurxInstance {
    if (typeof document === 'undefined') {
      throw new Error('Aurx.init requires a browser DOM environment.');
    }

    registerAurxElement();

    let host: HTMLElement | null = null;
    let createdWrapper = false;

    if (typeof target === 'string') {
      host = document.querySelector<HTMLElement>(target);
      if (!host) {
        throw new Error(`Aurx.init: target element "${target}" not found.`);
      }
    } else if (target instanceof HTMLElement) {
      host = target;
    } else {
      host = document.createElement('div');
      host.setAttribute('data-aurx-container', 'true');
      document.body.appendChild(host);
      createdWrapper = true;
    }

    const element = document.createElement('aurx-chat') as AurxChatElement;
    if (options?.apiClient) element.apiClient = options.apiClient;
    if (options?.sessionStore) element.sessionStore = options.sessionStore;
    if (options?.pendingQueue) element.pendingQueue = options.pendingQueue;
    element.config = config;
    host.appendChild(element);

    return {
      element,
      update(nextConfig: unknown) {
        element.config = nextConfig;
      },
      destroy() {
        element.destroy();
        if (createdWrapper && host?.parentNode) {
          host.parentNode.removeChild(host);
        }
      },
    };
  },
};
