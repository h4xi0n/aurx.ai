import { describe, expect, it } from 'vitest';
import { CredentialVault, CredentialVaultError } from '../security/credentialVault.js';

describe('CredentialVault (#8)', () => {
  it('encrypts and decrypts with AES-256-GCM using unique 12-byte IVs and rejects tampering', () => {
    const vault = new CredentialVault({
      encryptionKey: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });

    const token = 'ghp_super_secret_pat_token_12345';
    const enc1 = vault.encrypt(token);
    const enc2 = vault.encrypt(token);

    expect(enc1.encryptedBlob).not.toBe(enc2.encryptedBlob);
    expect(enc1.encryptedBlob).not.toContain(token);
    expect(vault.decrypt(enc1.encryptedBlob)).toBe(token);
    expect(vault.decrypt(enc2.encryptedBlob)).toBe(token);

    // Tamper with auth tag / ciphertext
    const parts = enc1.encryptedBlob.split(':');
    parts[3] = Buffer.from('tampered-ciphertext').toString('base64');
    expect(() => vault.decrypt(parts.join(':'))).toThrow(CredentialVaultError);
  });

  it('rejects missing or dev-fallback encryption key when NODE_ENV=production', () => {
    expect(() => new CredentialVault({ nodeEnv: 'production' })).toThrow(CredentialVaultError);
    expect(
      () =>
        new CredentialVault({
          nodeEnv: 'production',
          encryptionKey: 'aurx-dev-ephemeral-key-do-not-use-in-prod',
        })
    ).toThrow(CredentialVaultError);

    const prodVault = new CredentialVault({
      nodeEnv: 'production',
      encryptionKey: 'prod-strong-secret-key-0123456789abcdef',
    });
    expect(prodVault.decrypt(prodVault.encrypt('secret-token').encryptedBlob)).toBe('secret-token');
  });
});
