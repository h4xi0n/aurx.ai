import { describe, expect, it } from 'vitest';
import { validateAurxConfig } from '../config/validate.js';

describe('validateAurxConfig (#1)', () => {
  it('returns { ok: true, config } with defaults for valid configuration', () => {
    const result = validateAurxConfig({
      agentName: 'AURX.AI Docs Assistant',
      modelProvider: 'mock',
      knowledgeSources: [
        { id: 'doc-1', title: 'Getting Started', type: 'inline', content: 'Hello AURX.AI' },
      ],
      theme: 'system',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config.agentName).toBe('AURX.AI Docs Assistant');
      expect(result.config.apiBaseUrl).toBe('/api/v1');
      expect(result.config.minConfidence).toBe(0.25);
      expect(result.config.topK).toBe(5);
      expect(result.config.timeoutMs).toBe(15000);
    }
  });

  it('returns { ok: false, issues } without throwing for null or invalid inputs', () => {
    const nullResult = validateAurxConfig(null);
    expect(nullResult.ok).toBe(false);

    const invalidResult = validateAurxConfig({
      agentName: '',
      modelProvider: 'unknown-provider',
      knowledgeSources: 'not-an-array',
      theme: 'neon',
    });
    expect(invalidResult.ok).toBe(false);
    if (!invalidResult.ok) {
      expect(invalidResult.issues.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('rejects unknown fields (like apiKey) and redacts secret-like strings in error output', () => {
    const throwingProxy = new Proxy(
      {},
      {
        get() {
          throw new Error('Failed reading sk-proj-secret1234567890abcdef');
        },
      }
    );

    const proxyResult = validateAurxConfig(throwingProxy);
    expect(proxyResult.ok).toBe(false);
    if (!proxyResult.ok) {
      const joined = proxyResult.issues.map((i) => i.message).join(' ');
      expect(joined).not.toContain('sk-proj-secret1234567890abcdef');
      expect(joined).toContain('[REDACTED]');
    }

    const strictResult = validateAurxConfig({
      agentName: 'AURX.AI',
      modelProvider: 'openai',
      knowledgeSources: [],
      theme: 'light',
      apiKey: 'sk-live-1234567890',
    });
    expect(strictResult.ok).toBe(false);
  });

  it('supports optional audience, authToken, and domainPreset (healthcare | general)', () => {
    const result = validateAurxConfig({
      agentName: 'St. Jude Patient Portal',
      modelProvider: 'mock',
      knowledgeSources: [
        {
          id: 'doc-1',
          title: 'Discharge FAQ',
          type: 'inline',
          content: 'Follow up with your care team.',
          visibility: 'public',
          allowedRoles: ['patient', 'staff', 'admin'],
        },
      ],
      theme: 'light',
      audience: 'patient',
      authToken: 'tok_patient_session_123',
      domainPreset: 'healthcare',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config.audience).toBe('patient');
      expect(result.config.authToken).toBe('tok_patient_session_123');
      expect(result.config.domainPreset).toBe('healthcare');
    }
  });
});
