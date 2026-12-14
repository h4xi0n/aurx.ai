import { describe, expect, it } from 'vitest';
import type { LLMProviderAdapter } from '@aurx/core/adapters';
import { MockEmbeddingAdapter } from '@aurx/core/rag';
import { createApp } from '../app.js';
import { SqliteHybridStore } from '../adapters/sqliteHybridStore.js';
import { hashApiKey } from '../middleware/auth.js';

describe('Security Hardening Regressions (EIP-01)', () => {
  it('requires authentication on org/project/source/insight/usage routes and blocks cross-org spoofing by static staff token', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const ADMIN_TOKEN = 'admin-token-eip01';
    const STAFF_TOKEN = 'staff-token-eip01';

    const { app } = createApp({
      vectorStore: store,
      platformStorage: store,
      env: {
        AURX_ADMIN_TOKEN: ADMIN_TOKEN,
        AURX_STAFF_TOKEN: STAFF_TOKEN,
        mockChunkDelayMs: 0,
      },
    });

    const orgRes = await app.request('/api/v1/orgs', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({ name: 'Tenant A', slug: 'tenant-a' }),
    });
    expect(orgRes.status).toBe(201);
    const orgA = ((await orgRes.json()) as { organization: { id: string } }).organization;

    // Anonymous requests must receive 401 on all management/insight/usage routes
    for (const path of [
      '/api/v1/orgs',
      `/api/v1/orgs/${orgA.id}`,
      `/api/v1/orgs/${orgA.id}/members`,
      `/api/v1/orgs/${orgA.id}/api-keys`,
      `/api/v1/orgs/${orgA.id}/audit-logs`,
      '/api/v1/projects',
      '/api/v1/sources',
      '/api/v1/insights',
      '/api/v1/usage',
    ]) {
      const res = await app.request(path);
      expect(res.status).toBe(401);
    }

    // Staff token cannot enumerate other orgs or spoof x-aurx-org-id / ?organizationId=
    const staffOrgsRes = await app.request('/api/v1/orgs', {
      headers: { Authorization: `Bearer ${STAFF_TOKEN}` },
    });
    expect(staffOrgsRes.status).toBe(200);
    const staffOrgs = ((await staffOrgsRes.json()) as { organizations: Array<{ id: string }> })
      .organizations;
    expect(staffOrgs.some((o) => o.id === orgA.id)).toBe(false);

    const staffSpoofRes = await app.request('/api/v1/projects', {
      headers: {
        Authorization: `Bearer ${STAFF_TOKEN}`,
        'x-aurx-org-id': orgA.id,
      },
    });
    expect(staffSpoofRes.status).toBe(403);

    const staffOrgDetailRes = await app.request(`/api/v1/orgs/${orgA.id}`, {
      headers: { Authorization: `Bearer ${STAFF_TOKEN}` },
    });
    expect(staffOrgDetailRes.status).toBe(403);

    store.close();
  });

  it('fails closed in NODE_ENV=production when static tokens are unset while still allowing valid API keys', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const rawKey = 'aurx_live_prod_test_key_0123456789abcdef';
    await store.createOrganization({
      id: 'org_prod',
      name: 'Prod Org',
      slug: 'prod-org',
      planTier: 'developer',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    await store.createApiKey({
      id: 'key_prod',
      organizationId: 'org_prod',
      name: 'Prod Key',
      keyHash: hashApiKey(rawKey),
      keyPrefix: rawKey.slice(0, 16),
      role: 'engineer',
      createdBy: 'system',
      createdAt: Date.now(),
    });

    const { app } = createApp({
      vectorStore: store,
      platformStorage: store,
      env: {
        NODE_ENV: 'production',
        AURX_ENCRYPTION_KEY: 'prod-encryption-key-0123456789abcdef',
        mockChunkDelayMs: 0,
      },
    });

    // Health stays public
    expect((await app.request('/api/v1/health')).status).toBe(200);

    // Anonymous calls fail closed
    expect((await app.request('/api/v1/orgs')).status).toBe(401);
    expect((await app.request('/api/v1/projects')).status).toBe(401);
    expect(
      (
        await app.request('/api/v1/documents', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ filename: 'x.md', content: 'hello' }),
        })
      ).status
    ).toBe(403);
    expect((await app.request('/api/v1/documents/any-id', { method: 'DELETE' })).status).toBe(403);

    // Valid provisioned API key still works
    const authedProjects = await app.request('/api/v1/projects', {
      headers: { Authorization: `Bearer ${rawKey}` },
    });
    expect(authedProjects.status).toBe(200);

    store.close();
  });

  it('enforces allowedProjectIds across projects, sources, insights, and getChunkByIndex', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const ADMIN_TOKEN = 'admin-proj-scope';

    const { app } = createApp({
      vectorStore: store,
      platformStorage: store,
      env: { AURX_ADMIN_TOKEN: ADMIN_TOKEN, mockChunkDelayMs: 0 },
    });

    const org = await store.createOrganization({
      id: 'org_scope',
      name: 'Scope Org',
      slug: 'scope-org',
      planTier: 'developer',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const projA = await store.createProject({
      id: 'proj_a',
      organizationId: org.id,
      name: 'Project A',
      slug: 'project-a',
      visibility: 'org',
      createdBy: 'admin',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const projB = await store.createProject({
      id: 'proj_b',
      organizationId: org.id,
      name: 'Project B',
      slug: 'project-b',
      visibility: 'org',
      createdBy: 'admin',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const srcB = await store.createSource({
      id: 'src_b',
      organizationId: org.id,
      projectId: projB.id,
      provider: 'github',
      name: 'Secret Repo B',
      status: 'connected',
      config: { repoFullName: 'acme/secret-b' },
      visibility: 'org',
      createdBy: 'admin',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });

    await store.upsertChunks(
      {
        id: 'doc_b',
        filename: 'secret.md',
        ext: '.md',
        sizeBytes: 20,
        chunkCount: 1,
        status: 'indexed',
        createdAt: Date.now(),
        visibility: 'org',
        allowedRoles: ['staff', 'admin'],
        organizationId: org.id,
        projectId: projB.id,
        sourceId: srcB.id,
        externalPath: 'secret.md',
        contentHash: 'hash-secret-b',
        indexedAt: Date.now(),
      },
      [
        {
          id: 'doc_b#0',
          documentId: 'doc_b',
          chunkIndex: 0,
          title: 'Secret',
          location: 'secret.md',
          content: 'Secret content in project B',
          createdAt: Date.now(),
          embedding: [1, 0],
          visibility: 'org',
          allowedRoles: ['staff', 'admin'],
          organizationId: org.id,
          projectId: projB.id,
          sourceId: srcB.id,
        },
      ]
    );

    const keyRes = await app.request(`/api/v1/orgs/${org.id}/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ADMIN_TOKEN}`,
      },
      body: JSON.stringify({
        name: 'Proj A Only',
        role: 'engineer',
        projectIds: [projA.id],
      }),
    });
    expect(keyRes.status).toBe(201);
    const scopedKey = ((await keyRes.json()) as { secretKey: string }).secretKey;

    // Projects list only returns proj_a
    const listProjRes = await app.request('/api/v1/projects', {
      headers: { Authorization: `Bearer ${scopedKey}` },
    });
    expect(listProjRes.status).toBe(200);
    const listedProjects = ((await listProjRes.json()) as { projects: Array<{ id: string }> })
      .projects;
    expect(listedProjects.map((p) => p.id)).toEqual([projA.id]);

    // Direct access to proj_b is 403
    expect(
      (
        await app.request(`/api/v1/projects/${projB.id}`, {
          headers: { Authorization: `Bearer ${scopedKey}` },
        })
      ).status
    ).toBe(403);

    // Sources & insights deny proj_b
    expect(
      (
        await app.request(`/api/v1/sources?projectId=${projB.id}`, {
          headers: { Authorization: `Bearer ${scopedKey}` },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(`/api/v1/sources/${srcB.id}/sync`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${scopedKey}` },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await app.request(`/api/v1/insights?projectId=${projB.id}`, {
          headers: { Authorization: `Bearer ${scopedKey}` },
        })
      ).status
    ).toBe(403);

    // Insights without query param only counts proj_a and 0 sources
    const insightsRes = await app.request('/api/v1/insights', {
      headers: { Authorization: `Bearer ${scopedKey}` },
    });
    expect(insightsRes.status).toBe(200);
    const insightsJson = (await insightsRes.json()) as {
      summary: { projectCount: number; sourceCount: number };
    };
    expect(insightsJson.summary.projectCount).toBe(1);
    expect(insightsJson.summary.sourceCount).toBe(0);

    // getChunkByIndex enforces projectIds
    const blockedChunks = await store.getChunkByIndex('doc_b', 0, {
      organizationId: org.id,
      projectIds: [projA.id],
      roles: ['staff', 'admin'],
    });
    expect(blockedChunks).toHaveLength(0);

    store.close();
  });

  it('places tool observations in <tool_observations> outside <user_input> in RagAgentService', async () => {
    const store = new SqliteHybridStore({ dbPath: ':memory:' });
    const capturedPrompts: string[] = [];
    let callCount = 0;

    const llm: LLMProviderAdapter = {
      async *streamChat({ systemPrompt }) {
        capturedPrompts.push(systemPrompt);
        callCount++;
        if (callCount === 1) {
          yield '<tool_call>{"name":"list_project_sources","arguments":{}}</tool_call>';
        } else {
          yield 'Done [1].';
        }
      },
    };

    const { app, ingestionService } = createApp({
      vectorStore: store,
      platformStorage: store,
      providerResolver: () => ({
        provider: 'mock',
        llm,
        embedding: new MockEmbeddingAdapter(),
      }),
      env: { mockChunkDelayMs: 0 },
    });

    await ingestionService.ingestDocument({
      filename: 'guide.md',
      data: 'Aurx architecture guide.',
      visibility: 'public',
      allowedRoles: ['patient', 'staff', 'admin'],
    });

    const res = await app.request('/api/v1/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'sess-tool-iso',
        message: 'Summarize the architecture guide',
      }),
    });
    expect(res.status).toBe(200);
    await res.text();

    expect(capturedPrompts.length).toBeGreaterThanOrEqual(2);
    const secondPrompt = capturedPrompts[1]!;
    expect(secondPrompt).toContain('<tool_observations>');
    expect(secondPrompt.slice(secondPrompt.lastIndexOf('<user_input>'))).not.toContain('Connected sources');

    store.close();
  });
});
