import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EnvKeyring, SecretBox, SecretsUnavailableError } from './secrets.js';

const masterKey = () => randomBytes(32).toString('base64');

describe('SecretBox', () => {
  it('round-trips a secret, and never stores it in the clear', async () => {
    const box = new SecretBox(new EnvKeyring(`k1:${masterKey()}`));
    const sealed = await box.seal('sk-live-abcdef123456', 'dealer-a:openai');
    expect(sealed.keyId).toBe('k1');
    expect(sealed.ciphertext).not.toContain('abcdef');
    expect(await box.open(sealed, 'dealer-a:openai')).toBe('sk-live-abcdef123456');
    // A fresh data key and IV each time.
    expect((await box.seal('sk-live-abcdef123456', 'dealer-a:openai')).ciphertext).not.toBe(
      sealed.ciphertext,
    );
  });

  it('only opens in the context it was sealed for', async () => {
    const box = new SecretBox(new EnvKeyring(`k1:${masterKey()}`));
    const sealed = await box.seal('sk-a', 'dealer-a:openai');
    await expect(box.open(sealed, 'dealer-b:openai')).rejects.toThrow();
    await expect(box.open(sealed, 'dealer-a:anthropic')).rejects.toThrow();
  });

  it('detects tampering', async () => {
    const box = new SecretBox(new EnvKeyring(`k1:${masterKey()}`));
    const sealed = await box.seal('sk-a', 'ctx');
    // Not the last character: its low bits are base64 padding, ignored when decoding.
    const at = sealed.ciphertext.length - 5;
    const swapped = sealed.ciphertext[at] === 'A' ? 'B' : 'A';
    const ciphertext = sealed.ciphertext.slice(0, at) + swapped + sealed.ciphertext.slice(at + 1);
    await expect(box.open({ ...sealed, ciphertext }, 'ctx')).rejects.toThrow();
  });

  it('rotates: old secrets still open, and rewrapping moves them to the new key', async () => {
    const k1 = masterKey();
    const old = new SecretBox(new EnvKeyring(`k1:${k1}`));
    const sealed = await old.seal('sk-a', 'ctx');

    const k2 = masterKey();
    const rotated = new SecretBox(new EnvKeyring(`k1:${k1},k2:${k2}`, 'k2'));
    expect(await rotated.open(sealed, 'ctx')).toBe('sk-a');
    const rewrapped = await rotated.rewrap(sealed);
    expect(rewrapped.keyId).toBe('k2');
    expect(rewrapped.ciphertext.split('.')[2]).toBe(sealed.ciphertext.split('.')[2]);
    expect(await rotated.open(rewrapped, 'ctx')).toBe('sk-a');
    expect(await rotated.rewrap(rewrapped)).toBe(rewrapped);

    // Once k1 is retired, only the rewrapped secret opens.
    const retired = new SecretBox(new EnvKeyring(`k2:${k2}`));
    expect(await retired.open(rewrapped, 'ctx')).toBe('sk-a');
    await expect(retired.open(sealed, 'ctx')).rejects.toThrow(SecretsUnavailableError);
  });

  it('refuses malformed master keys', () => {
    expect(() => new EnvKeyring('k1:short')).toThrow(SecretsUnavailableError);
    expect(() => new EnvKeyring(`k1:${masterKey()}`, 'k9')).toThrow(SecretsUnavailableError);
    expect(() => new EnvKeyring('')).toThrow(SecretsUnavailableError);
  });
});
