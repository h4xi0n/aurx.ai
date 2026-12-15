import { createRoot, type Root } from 'react-dom/client';
import type { AurxApiClient, PendingQueue, SessionStore } from '@aurx/core';
import { AURX_ALL_CSS, AurxChat } from '@aurx/react';

const BaseHTMLElement: typeof HTMLElement =
  typeof HTMLElement !== 'undefined'
    ? HTMLElement
    : (class {} as unknown as typeof HTMLElement);

const OBSERVED_ATTRIBUTES = [
  'endpoint',
  'theme',
  'title',
  'domain-preset',
  'audience',
  'auth-token',
  'agent-name',
  'model-provider',
  'welcome-message',
  'compact',
  'hide-header',
] as const;

// Reset .aurx-root min-height so embedded containers control height via the host element
const HOST_LAYOUT_CSS = `:host { display: block; width: 100%; height: 100%; }
.aurx-shadow-mount { width: 100%; height: 100%; }
.aurx-shadow-mount .aurx-root { min-height: 0; }`;

/**
 * Framework-agnostic `<aurx-chat>` Custom Element rendering {@link AurxChat}
 * inside an isolated Shadow DOM root with bundled `@aurx/react` styles.
 *
 * Observed attributes: `endpoint`, `theme`, `title`, `domain-preset`, `audience`,
 * `auth-token`, `agent-name`, `model-provider`, `welcome-message`, `compact`,
 * and `hide-header` (boolean attributes `compact` and `hide-header` are enabled
 * whenever present and not `"false"`).
 */
export class AurxChatElement extends BaseHTMLElement {
  static get observedAttributes(): readonly string[] {
    return OBSERVED_ATTRIBUTES;
  }

  private _config: unknown = undefined;
  private _hasExplicitConfig = false;
  private _apiClient?: AurxApiClient;
  private _sessionStore?: SessionStore;
  private _pendingQueue?: PendingQueue;
  private _shadowRootRef: ShadowRoot | null = null;
  private _mountNode: HTMLDivElement | null = null;
  private _reactRoot: Root | null = null;

  constructor() {
    super();
    if (typeof this.attachShadow === 'function') {
      this._shadowRootRef = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    }
  }

  get config(): unknown {
    return this._config;
  }

  set config(value: unknown) {
    this._config = value;
    this._hasExplicitConfig = true;
    if (this.isConnected) {
      this.render();
    }
  }

  get apiClient(): AurxApiClient | undefined {
    return this._apiClient;
  }

  set apiClient(value: AurxApiClient | undefined) {
    this._apiClient = value;
    if (this.isConnected) {
      this.render();
    }
  }

  get sessionStore(): SessionStore | undefined {
    return this._sessionStore;
  }

  set sessionStore(value: SessionStore | undefined) {
    this._sessionStore = value;
    if (this.isConnected) {
      this.render();
    }
  }

  get pendingQueue(): PendingQueue | undefined {
    return this._pendingQueue;
  }

  set pendingQueue(value: PendingQueue | undefined) {
    this._pendingQueue = value;
    if (this.isConnected) {
      this.render();
    }
  }

  connectedCallback(): void {
    this.ensureShadowStructure();
    this.render();
  }

  attributeChangedCallback(
    _name: string,
    oldValue: string | null,
    newValue: string | null
  ): void {
    if (oldValue !== newValue && this.isConnected) {
      this.render();
    }
  }

  disconnectedCallback(): void {
    this.unmountReact();
  }

  /** Unmounts the internal React tree and removes the custom element from the DOM. */
  destroy(): void {
    this.unmountReact();
    this.remove();
  }

  private ensureShadowStructure(): void {
    if (!this._shadowRootRef) {
      this._shadowRootRef = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    }

    if (!this._shadowRootRef.querySelector('style[data-aurx-styles]')) {
      const styleEl = document.createElement('style');
      styleEl.setAttribute('data-aurx-styles', 'true');
      styleEl.textContent = `${HOST_LAYOUT_CSS}\n${AURX_ALL_CSS}`;
      this._shadowRootRef.appendChild(styleEl);
    }

    if (!this._mountNode) {
      const existingMount = this._shadowRootRef.querySelector<HTMLDivElement>(
        '.aurx-shadow-mount'
      );
      if (existingMount) {
        this._mountNode = existingMount;
      } else {
        const mount = document.createElement('div');
        mount.className = 'aurx-shadow-mount';
        this._shadowRootRef.appendChild(mount);
        this._mountNode = mount;
      }
    }
  }

  private resolveConfig(): unknown {
    const attrOverrides: Record<string, unknown> = {};

    const endpoint = this.getAttribute('endpoint');
    if (endpoint !== null) attrOverrides.apiBaseUrl = endpoint;

    const theme = this.getAttribute('theme');
    if (theme !== null) attrOverrides.theme = theme;

    const title = this.getAttribute('title') ?? this.getAttribute('agent-name');
    if (title !== null) attrOverrides.agentName = title;

    const domainPreset = this.getAttribute('domain-preset');
    if (domainPreset !== null) attrOverrides.domainPreset = domainPreset;

    const audience = this.getAttribute('audience');
    if (audience !== null) attrOverrides.audience = audience;

    const authToken = this.getAttribute('auth-token');
    if (authToken !== null) attrOverrides.authToken = authToken;

    const modelProvider = this.getAttribute('model-provider');
    if (modelProvider !== null) attrOverrides.modelProvider = modelProvider;

    const welcomeMessage = this.getAttribute('welcome-message');
    if (welcomeMessage !== null) attrOverrides.welcomeMessage = welcomeMessage;

    if (this._hasExplicitConfig) {
      if (
        typeof this._config === 'object' &&
        this._config !== null &&
        !Array.isArray(this._config)
      ) {
        return {
          ...(this._config as Record<string, unknown>),
          ...attrOverrides,
        };
      }
      return this._config;
    }

    return {
      agentName: 'Aurx Assistant',
      modelProvider: 'mock',
      knowledgeSources: [],
      theme: 'light',
      ...attrOverrides,
    };
  }

  private render(): void {
    if (!this._mountNode) {
      return;
    }

    if (!this._reactRoot) {
      this._reactRoot = createRoot(this._mountNode);
    }

    const compact =
      this.hasAttribute('compact') && this.getAttribute('compact') !== 'false';
    const hideHeader =
      this.hasAttribute('hide-header') && this.getAttribute('hide-header') !== 'false';

    this._reactRoot.render(
      <AurxChat
        config={this.resolveConfig()}
        compact={compact}
        hideHeader={hideHeader}
        apiClient={this._apiClient}
        sessionStore={this._sessionStore}
        pendingQueue={this._pendingQueue}
      />
    );
  }

  private unmountReact(): void {
    if (this._reactRoot) {
      this._reactRoot.unmount();
      this._reactRoot = null;
    }
  }
}

/**
 * Registers the `<aurx-chat>` Custom Element if running in a browser and not yet defined.
 */
export function registerAurxElement(tagName = 'aurx-chat'): void {
  if (
    typeof window !== 'undefined' &&
    typeof customElements !== 'undefined' &&
    !customElements.get(tagName)
  ) {
    customElements.define(tagName, AurxChatElement);
  }
}
