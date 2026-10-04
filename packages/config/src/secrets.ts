import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Wraps and unwraps data keys with a master key (ADR-0008). The env keyring below
 * is one implementation; a KMS client is another. Async so a KMS call fits.
 */
export interface KeyWrapper {
  /** New secrets are sealed with this master key. */
  readonly activeKeyId: string;
  wrap(dataKey: Buffer): Promise<{ keyId: string; wrapped: string }>;
  unwrap(keyId: string, wrapped: string): Promise<Buffer>;
}

/** A sealed secret as stored: the master key id (for rotation) and the envelope. */
export interface SealedSecret {
  keyId: string;
  ciphertext: string;
}

export class SecretsUnavailableError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'SecretsUnavailableError';
  }
}

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

function encrypt(key: Buffer, plaintext: Buffer, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(Buffer.from(aad));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function decrypt(key: Buffer, sealed: string, aad: string): Buffer {
  const raw = Buffer.from(sealed, 'base64url');
  const decipher = createDecipheriv(ALGORITHM, key, raw.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
}

/**
 * Master keys from the environment: `SECRETS_MASTER_KEYS=id:base64,id2:base64`
 * (32-byte keys), `SECRETS_ACTIVE_KEY_ID` picks the one new secrets use (default:
 * the first). Old keys stay listed until every secret has been rewrapped.
 */
export class EnvKeyring implements KeyWrapper {
  readonly activeKeyId: string;
  private readonly keys: Map<string, Buffer>;

  constructor(masterKeys: string, activeKeyId?: string) {
    this.keys = new Map(
      masterKeys
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) => {
          const [id, encoded] = entry.split(':');
          const key = Buffer.from(encoded ?? '', 'base64');
          if (!id || key.length !== 32)
            throw new SecretsUnavailableError('Each master key must be "id:<32 bytes, base64>"');
          return [id, key] as const;
        }),
    );
    const active = activeKeyId || this.keys.keys().next().value;
    if (!active || !this.keys.has(active))
      throw new SecretsUnavailableError('The active master key is not in SECRETS_MASTER_KEYS');
    this.activeKeyId = active;
  }

  async wrap(dataKey: Buffer) {
    const keyId = this.activeKeyId;
    return { keyId, wrapped: encrypt(this.key(keyId), dataKey, `master:${keyId}`) };
  }

  async unwrap(keyId: string, wrapped: string) {
    return decrypt(this.key(keyId), wrapped, `master:${keyId}`);
  }

  private key(keyId: string): Buffer {
    const key = this.keys.get(keyId);
    if (!key) throw new SecretsUnavailableError(`Master key ${keyId} is not configured`);
    return key;
  }
}

/**
 * AES-256-GCM envelope encryption (ADR-0008): each secret gets its own data key,
 * wrapped by a master key. `context` is bound as associated data (e.g. the
 * dealership and provider), so a sealed value only opens where it was sealed.
 */
export class SecretBox {
  constructor(private readonly wrapper: KeyWrapper) {}

  get activeKeyId(): string {
    return this.wrapper.activeKeyId;
  }

  async seal(plaintext: string, context: string): Promise<SealedSecret> {
    const dataKey = randomBytes(32);
    const { keyId, wrapped } = await this.wrapper.wrap(dataKey);
    const payload = encrypt(dataKey, Buffer.from(plaintext, 'utf8'), context);
    return { keyId, ciphertext: [VERSION, wrapped, payload].join('.') };
  }

  async open(secret: SealedSecret, context: string): Promise<string> {
    const [version, wrapped, payload] = secret.ciphertext.split('.');
    if (version !== VERSION || !wrapped || !payload)
      throw new SecretsUnavailableError('Unknown secret format');
    const dataKey = await this.wrapper.unwrap(secret.keyId, wrapped);
    return decrypt(dataKey, payload, context).toString('utf8');
  }

  /** Rewraps the data key with the active master key; the payload is unchanged. */
  async rewrap(secret: SealedSecret): Promise<SealedSecret> {
    if (secret.keyId === this.activeKeyId) return secret;
    const [version, wrapped, payload] = secret.ciphertext.split('.');
    const dataKey = await this.wrapper.unwrap(secret.keyId, wrapped ?? '');
    const rewrapped = await this.wrapper.wrap(dataKey);
    return {
      keyId: rewrapped.keyId,
      ciphertext: [version, rewrapped.wrapped, payload].join('.'),
    };
  }
}

/** The box for the configured master keys, or null when none are set (dealership secrets are off). */
export function secretBoxFromEnv(env: {
  SECRETS_MASTER_KEYS?: string;
  SECRETS_ACTIVE_KEY_ID?: string;
}): SecretBox | null {
  return env.SECRETS_MASTER_KEYS
    ? new SecretBox(new EnvKeyring(env.SECRETS_MASTER_KEYS, env.SECRETS_ACTIVE_KEY_ID))
    : null;
}
