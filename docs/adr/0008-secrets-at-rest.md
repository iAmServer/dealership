# ADR-0008: Dealership secrets at rest

**Status:** Accepted · **Stage:** 8.6 · Dealership AI keys removed by ADR-0010: `SecretBox` now seals
integration credentials only.

## Context

From Stage 8.6 a dealership can enter its own API key for an AI provider, so usage is billed to it.
Phase 11 adds CRM and DMS credentials the same way. These are third-party secrets that the platform
must use on the dealership's behalf. A database leak, a backup, a log line or an audit entry must not
expose them, and one dealership's secret must never be used for another.

## Decision

- **Envelope encryption with AES-256-GCM** (`SecretBox`, `@dealership/config/node`).
  - Each secret gets a fresh 32-byte data key.
  - The data key encrypts the secret; a master key wraps the data key.
  - The stored value is `v1.<wrapped data key>.<payload>`. Each part holds an IV, an auth tag and the
    ciphertext.
- **Bound to its owner.** The payload's associated data is `ai-key:<dealershipId>:<provider>`. A sealed
  value copied to another dealership or provider fails authentication instead of decrypting.
- **Master keys come from a `KeyWrapper`.**
  - Today: `EnvKeyring`, configured by `SECRETS_MASTER_KEYS` (`id:<base64>`, comma-separated) and
    `SECRETS_ACTIVE_KEY_ID`.
  - In production a KMS client can implement the same interface (`wrap`/`unwrap` of the data key).
    Then the master key never leaves the KMS.
- **Rotation.**
  - Each record stores the `keyId` of the master key that wrapped it.
  - To rotate, add a new master key and make it active. On start-up the API rewraps every record still
    on an older key; only the small wrapped data key changes, not the payload.
  - Once no record uses the old key, remove it.
- **Never readable back.**
  - The API returns the provider, the last 4 characters, a status and the last verified date.
  - Keys are decrypted only to build a model for a single turn (`AIKeysService.keysFor`).
  - Audit entries store the request body through `redactSecrets` (`apiKey` → `[REDACTED]`).
  - Logs name only the dealership and provider. Error responses never echo the key.
  - Tests check responses, audit entries and the process output.
- **Lifecycle.**
  - A key is checked with a free call (listing models) when saved. A rejected key is refused. An
    unreachable provider stores it as `UNVERIFIED`.
  - When a provider rejects a stored key during a turn (401/403), the key is marked `INVALID` and no
    longer used, and the turn falls back to the backup model (`KEY_REJECTED`).
  - Without its own key, a dealership uses the platform's key only if `ALLOW_PLATFORM_AI_KEYS` is
    true.

## Consequences

- Without `SECRETS_MASTER_KEYS`, dealerships can't store keys (`SECRETS_UNAVAILABLE`). Everything else
  works on platform keys.
- Losing every master key makes stored secrets unrecoverable. Dealerships would have to enter them
  again. Master keys must be backed up separately from the database.
- Rewrapping at start-up assumes a modest number of records. A large backlog would move to a job.
