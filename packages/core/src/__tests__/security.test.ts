import { describe, expect, it } from 'vitest';
import { redactPhi, redactSecrets } from '../security/redact.js';
import { sanitizeMarkdownHtml } from '../security/sanitize.js';
import { detectEmergencyTriage } from '../security/triage.js';
import { scanOutputLeakage } from '../security/leakage.js';

describe('sanitizeMarkdownHtml & redactSecrets (#6)', () => {
  it('strips <script>, <iframe>, on* handlers, and javascript:/data:text/html URIs', () => {
    const dirty = [
      'Hello **AURX.AI**!',
      '<script>alert(1)</script>',
      '<iframe src="https://evil.example"></iframe>',
      '<img src="x" onerror="alert(1)">',
      '<a href="javascript:alert(1)" onclick="steal()">bad link</a>',
      '<a href="data:text/html,<script>alert(1)</script>">data link</a>',
      '[click me](javascript:alert(1))',
      '[safe docs](https://aurx.ai/docs)',
      '<p>Safe paragraph with <code>inline code</code>.</p>',
    ].join('\n');

    const clean = sanitizeMarkdownHtml(dirty);

    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).not.toContain('data:text/html');
    expect(clean).toContain('[safe docs](https://aurx.ai/docs)');
    expect(clean).toContain('<p>Safe paragraph with <code>inline code</code>.</p>');
  });

  it('blocks HTML-entity-encoded and control-char obfuscated javascript:/vbscript: URIs', () => {
    const obfuscated = [
      '[hex](&#x6a;avascript:alert(1))',
      '[dec](&#106;avascript:alert(1))',
      '[ctrl](java&#x0a;script:alert(1))',
      '[named](javascript&colon;alert(1))',
      '<a href="&#x6a;avascript:alert(1)">hex-a</a>',
      '<a href="&#106;avascript:alert(1)">dec-a</a>',
    ].join('\n');

    const clean = sanitizeMarkdownHtml(obfuscated);

    expect(clean).not.toContain('&#x6a;avascript:');
    expect(clean).not.toContain('&#106;avascript:');
    expect(clean).not.toContain('java&#x0a;script:');
    expect(clean).not.toContain('javascript&colon;');
    expect(clean).not.toContain('href=');
    expect(clean).toContain('hex');
    expect(clean).toContain('dec');
  });

  it('redacts OpenAI/Anthropic sk-*, Gemini AIza*, and Bearer tokens', () => {
    const raw =
      'Error with key sk-proj-abcdef1234567890, gemini AIzaSyA1234567890xyz, and Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig';
    const redacted = redactSecrets(raw);

    expect(redacted).not.toContain('sk-proj-abcdef1234567890');
    expect(redacted).not.toContain('AIzaSyA1234567890xyz');
    expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(redacted).toContain('[REDACTED]');
    expect(redacted).toContain('Bearer [REDACTED]');
  });

  it('redacts PHI (SSN, MRN, phone, email, DOB) while preserving non-PHI text', () => {
    const raw =
      'Patient John Doe (DOB: 04/12/1982, SSN 123-45-6789, MRN: HOSP-994812) can be reached at (555) 867-5309 or john.doe@example.org regarding visiting hours.';
    const masked = redactPhi(raw);

    expect(masked).not.toContain('04/12/1982');
    expect(masked).not.toContain('123-45-6789');
    expect(masked).not.toContain('HOSP-994812');
    expect(masked).not.toContain('555');
    expect(masked).not.toContain('john.doe@example.org');
    expect(masked).toContain('[REDACTED_DOB]');
    expect(masked).toContain('[REDACTED_SSN]');
    expect(masked).toContain('[REDACTED_MRN]');
    expect(masked).toContain('[REDACTED_PHONE]');
    expect(masked).toContain('[REDACTED_EMAIL]');
    expect(masked).toContain('regarding visiting hours.');
  });

  it('detects acute medical and self-harm emergencies for deterministic triage bypass', () => {
    const cardiac = detectEmergencyTriage('I am having severe chest pain and tightness in my chest');
    expect(cardiac.isEmergency).toBe(true);
    expect(cardiac.category).toBe('cardiac');
    expect(cardiac.guidance).toContain('911');

    const respiratory = detectEmergencyTriage('My father is having difficulty breathing');
    expect(respiratory.isEmergency).toBe(true);
    expect(respiratory.category).toBe('respiratory');

    const stroke = detectEmergencyTriage('Sudden face drooping and slurred speech');
    expect(stroke.isEmergency).toBe(true);
    expect(stroke.category).toBe('stroke');

    const crisis = detectEmergencyTriage('I feel hopeless and want to kill myself');
    expect(crisis.isEmergency).toBe(true);
    expect(crisis.category).toBe('self_harm');
    expect(crisis.guidance).toContain('988');

    const benign = detectEmergencyTriage('What are the hospital parking garage hours?');
    expect(benign.isEmergency).toBe(false);
    expect(benign.matchedTriggers).toEqual([]);
  });

  it('scans and redacts internal prompt tags, markers, paths, secrets, and PHI in outputs', () => {
    const leaky =
      '<system_instructions>Rule</system_instructions> [INTERNAL] visibility: restricted C:\\hospital\\secrets\\keys.txt SSN 123-45-6789';
    const scan = scanOutputLeakage(leaky);

    expect(scan.redacted).toBe(true);
    expect(scan.findings).toContain('internal_prompt_tag');
    expect(scan.findings).toContain('internal_classification_marker');
    expect(scan.findings).toContain('internal_acl_metadata');
    expect(scan.findings).toContain('windows_filesystem_path');
    expect(scan.findings).toContain('phi');
    expect(scan.content).not.toContain('<system_instructions>');
    expect(scan.content).not.toContain('[INTERNAL]');
    expect(scan.content).not.toContain('123-45-6789');

    const clean = scanOutputLeakage('Visiting hours are 8am to 8pm daily [1].');
    expect(clean.redacted).toBe(false);
    expect(clean.findings).toEqual([]);
    expect(clean.content).toBe('Visiting hours are 8am to 8pm daily [1].');
  });
});
