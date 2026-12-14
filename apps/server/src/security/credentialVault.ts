import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const DEV_FALLBACK_KEY = 'aurx-dev-ephemeral-key-do-not-use-in-prod';

export class CredentialVaultError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CredentialVaultError';
  }
}

function deriveKey32(rawKey: string): Buffer {
  const trimmed = rawKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const maybeBase64 = Buffer.from(trimmed, 'base64');
  if (maybeBase64.length === 32 && trimmed.endsWith('=')) {
    return maybeBase64;
  }
  return createHash('sha256').update(trimmed, 'utf8').digest();
}

export class CredentialVault {
  private readonly keysByVersion = new Map<number, Buffer>();
  private readonly activeVersion: number;

  constructor(
    options: { encryptionKey?: string; previousKeys?: Record<number, string>; nodeEnv?: string } = {}
  ) {
    const providedKey =
      options.encryptionKey?.trim() || process.env.AURX_ENCRYPTION_KEY?.trim() || '';
    const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV;

    if (nodeEnv === 'production' && (!providedKey || providedKey === DEV_FALLBACK_KEY)) {
      throw new CredentialVaultError(
        'AURX_ENCRYPTION_KEY must be configured with a non-default secret in production.'
      );
    }

    const raw = providedKey || DEV_FALLBACK_KEY;
    this.activeVersion = 1;
    this.keysByVersion.set(1, deriveKey32(raw));
    if (options.previousKeys) {
      for (const [ver, val] of Object.entries(options.previousKeys)) {
        this.keysByVersion.set(Number(ver), deriveKey32(val));
      }
    }
  }

  get currentKeyVersion(): number {
    return this.activeVersion;
  }

  encrypt(plaintext: string): { encryptedBlob: string; keyVersion: number } {
    if (!plaintext) {
      throw new CredentialVaultError('Cannot encrypt empty credential.');
    }
    const key = this.keysByVersion.get(this.activeVersion)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const encryptedBlob = `v${this.activeVersion}:${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
    return { encryptedBlob, keyVersion: this.activeVersion };
  }

  decrypt(encryptedBlob: string): string {
    const parts = encryptedBlob.split(':');
    if (parts.length !== 4 || !parts[0].startsWith('v')) {
      throw new CredentialVaultError('Malformed encrypted credential payload.');
    }
    const version = Number.parseInt(parts[0].slice(1), 10);
    const key = this.keysByVersion.get(version);
    if (!key) {
      throw new CredentialVaultError(`Unknown credential key version v${version}.`);
    }

    try {
      const iv = Buffer.from(parts[1], 'base64');
      const authTag = Buffer.from(parts[2], 'base64');
      const ciphertext = Buffer.from(parts[3], 'base64');
      const decipher = createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(authTag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plain.toString('utf8');
    } catch {
      throw new CredentialVaultError('Credential decryption or authentication tag verification failed.');
    }
  }

  encryptJson(payload: Record<string, unknown>): { encryptedBlob: string; keyVersion: number } {
    return this.encrypt(JSON.stringify(payload));
  }

  decryptJson<T = Record<string, unknown>>(encryptedBlob: string): T {
    return JSON.parse(this.decrypt(encryptedBlob)) as T;
  }
}
