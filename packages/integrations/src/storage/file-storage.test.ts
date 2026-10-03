import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { documentStorageKey, LocalFileStorage } from './file-storage.js';

const root = await mkdtemp(join(tmpdir(), 'storage-test-'));
afterAll(() => rm(root, { recursive: true, force: true }));

describe('LocalFileStorage', () => {
  const storage = new LocalFileStorage(root);

  it('stores, reads and deletes files', async () => {
    await storage.put('d1/doc/file.txt', new TextEncoder().encode('hello'));
    expect(new TextDecoder().decode(await storage.get('d1/doc/file.txt'))).toBe('hello');
    await storage.delete('d1/doc/file.txt');
    await expect(storage.get('d1/doc/file.txt')).rejects.toThrow();
    await expect(storage.delete('d1/doc/file.txt')).resolves.toBeUndefined();
  });

  it('refuses keys that escape the storage root', async () => {
    await expect(storage.put('../outside.txt', new Uint8Array())).rejects.toThrow(
      /Invalid storage key/,
    );
    await expect(storage.get('d1/../../etc/passwd')).rejects.toThrow(/Invalid storage key/);
  });
});

describe('documentStorageKey', () => {
  it('makes file names safe while keeping accents', () => {
    expect(documentStorageKey('d', 'doc', '../../Politique été (v2).pdf')).toBe(
      'd/doc/Politique_été_v2_.pdf',
    );
    expect(documentStorageKey('d', 'doc', '...')).toBe('d/doc/file');
  });
});
