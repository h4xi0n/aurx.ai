export type QuickstartPlatform = 'react' | 'mobile' | 'web-component';

export interface QuickstartSnippet {
  id: QuickstartPlatform;
  label: string;
  installCmd: string;
  filename: string;
  code: string;
  notes: string;
}

export const QUICKSTART_STORAGE_KEY = 'aurx.quickstart.tab';

export const QUICKSTART_SNIPPETS: QuickstartSnippet[] = [
  {
    id: 'react',
    label: 'React / Desktop',
    installCmd: 'pnpm add @aurx/react @aurx/core',
    filename: 'App.tsx',
    notes: 'Renders the adaptive 3-pane workspace on desktop (>= 1024px) with keyboard shortcuts and side-panel citations.',
    code: `import '@aurx/react/styles.css';
import { AurxChat } from '@aurx/react';

export function SupportAssistant() {
  return (
    <AurxChat
      config={{
        agentName: 'AURX.AI',
        apiBaseUrl: '/api/v1',
        modelProvider: 'openai',
        theme: 'light',
        knowledgeSources: [
          { id: 'docs', title: 'Product Docs', type: 'document' },
        ],
        starterPrompts: ['How do I configure webhook retries?'],
      }}
    />
  );
}`,
  },
  {
    id: 'mobile',
    label: 'Mobile / PWA',
    installCmd: 'pnpm add @aurx/react @aurx/core',
    filename: 'MobileChatShell.tsx',
    notes: 'Automatically switches to single-column stream, slide-over history drawer, >= 48x48px touch targets, and bottom-sheet citations.',
    code: `import '@aurx/react/styles.css';
import { AurxChat } from '@aurx/react';

// Pair with <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
export function MobileChatShell() {
  return (
    <main style={{ height: '100dvh' }}>
      <AurxChat
        config={{
          agentName: 'AURX.AI Mobile',
          apiBaseUrl: 'https://api.yourapp.com/api/v1',
          modelProvider: 'anthropic',
          theme: 'system',
          knowledgeSources: [
            { id: 'kb', title: 'Field Manual', type: 'document' },
          ],
        }}
      />
    </main>
  );
}`,
  },
  {
    id: 'web-component',
    label: 'Web Component <aurx-chat>',
    installCmd: 'pnpm add @aurx/embed',
    filename: 'index.html',
    notes: 'Framework-agnostic Shadow DOM custom element with full CSS isolation for Vue, Svelte, Astro, or static HTML.',
    code: `<script type="module">
  import '@aurx/embed';
</script>

<aurx-chat
  agent-name="AURX.AI"
  api-base-url="/api/v1"
  model-provider="gemini"
  theme="light"
></aurx-chat>`,
  },
];

export function isQuickstartPlatform(value: unknown): value is QuickstartPlatform {
  return value === 'react' || value === 'mobile' || value === 'web-component';
}

export function getStoredQuickstartTab(): QuickstartPlatform {
  if (typeof window === 'undefined') return 'react';
  try {
    const raw = window.localStorage.getItem(QUICKSTART_STORAGE_KEY);
    return isQuickstartPlatform(raw) ? raw : 'react';
  } catch {
    return 'react';
  }
}

export function setStoredQuickstartTab(tab: QuickstartPlatform): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUICKSTART_STORAGE_KEY, tab);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}
