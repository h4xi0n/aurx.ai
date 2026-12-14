import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConnectorRegistry } from '@aurx/core/adapters';
import { createApp } from '../app.js';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { GitHubConnector, verifyGitHubWebhookSignature } from '../connectors/githubConnector.js';

describe('GitHubConnector & Webhook HMAC (#10)', () => {
  it('lists resources respecting ignore globs, fetches changes via Compare API, and verifies HMAC webhooks', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/repos/acme/api')) {
        return new Response(JSON.stringify({ full_name: 'acme/api', default_branch: 'main', private: false }), { status: 200 });
      }
      if (url.includes('/branches/main')) {
        return new Response(JSON.stringify({ commit: { sha: 'head-sha-2' } }), { status: 200 });
      }
      if (url.includes('/git/trees/head-sha-2')) {
        return new Response(
          JSON.stringify({
            tree: [
              { path: 'src/index.ts', type: 'blob', sha: 'sha1', size: 120 },
              { path: 'node_modules/pkg/index.js', type: 'blob', sha: 'sha2', size: 10 },
              { path: 'dist/bundle.js', type: 'blob', sha: 'sha3', size: 10 },
              { path: '.git/HEAD', type: 'blob', sha: 'sha4', size: 10 },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/compare/base-sha-1...head-sha-2')) {
        return new Response(
          JSON.stringify({
            files: [
              { filename: 'src/index.ts', status: 'modified', sha: 'sha1-new' },
              { filename: 'src/old.ts', status: 'removed', sha: 'sha-old' },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/contents/src/index.ts')) {
        return new Response(
          JSON.stringify({
            encoding: 'base64',
            content: Buffer.from('export function hello() { return "hi"; }').toString('base64'),
          }),
          { status: 200 }
        );
      }
      return new Response('Not Found', { status: 404 });
    };

    const github = new GitHubConnector({ fetchFn: mockFetch });
    const config = { repoFullName: 'acme/api', branch: 'main' };

    const resources = [];
    for await (const r of github.listResources(null, config)) {
      resources.push(r);
    }
    expect(resources).toHaveLength(1);
    expect(resources[0].externalPath).toBe('src/index.ts');

    const delta = await github.fetchChanges(null, config, 'base-sha-1');
    expect(delta.addedOrModified).toHaveLength(1);
    expect(delta.deletedExternalIds).toEqual(['src/old.ts']);
    expect(delta.nextCursor).toBe('head-sha-2');

    const content = await github.fetchContent(null, config, resources[0]);
    expect(content.content).toContain('export function hello');

    // Webhook verification
    const secret = 'whsec_test_123';
    const payload = JSON.stringify({ ref: 'refs/heads/main', repository: { full_name: 'acme/api' } });
    const sig = `sha256=${createHmac('sha256', secret).update(payload).digest('hex')}`;
    expect(verifyGitHubWebhookSignature(payload, sig, secret)).toBe(true);
    expect(verifyGitHubWebhookSignature(payload, 'sha256=deadbeef', secret)).toBe(false);

    // Endpoint integration
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const registry = new ConnectorRegistry();
    registry.register(github);
    const { app } = createApp({
      vectorStore: store,
      platformStorage: store,
      connectors: registry,
      env: { AURX_GITHUB_WEBHOOK_SECRET: secret },
    });

    const createSrcRes = await app.request('/api/v1/sources', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: 'default',
        provider: 'github',
        name: 'acme/api',
        config,
        triggerInitialSync: false,
      }),
    });
    expect(createSrcRes.status).toBe(201);

    const badWebhook = await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=bad' },
      body: payload,
    });
    expect(badWebhook.status).toBe(401);

    const goodWebhook = await app.request('/api/v1/webhooks/github', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': sig },
      body: payload,
    });
    expect(goodWebhook.status).toBe(202);
    const goodJson = (await goodWebhook.json()) as { enqueuedJobs: string[] };
    expect(goodJson.enqueuedJobs).toHaveLength(1);

    store.close();
  });
});
