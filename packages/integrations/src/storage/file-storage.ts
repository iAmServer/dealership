import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, normalize, sep } from 'node:path';

/** Where uploaded knowledge files live. Local disk for now; object storage later. */
export interface FileStorage {
  put(key: string, data: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
}

export class StorageKeyError extends Error {}

/** `dealershipId/documentId/file-name.pdf`, with a file name safe on any disk. */
export function documentStorageKey(
  dealershipId: string,
  documentId: string,
  fileName: string,
): string {
  const baseName = fileName.split(/[\\/]/).pop() ?? '';
  const safeName =
    baseName
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}._-]+/gu, '_')
      .replace(/^\.+/, '')
      .slice(0, 120) || 'file';
  return `${dealershipId}/${documentId}/${safeName}`;
}

export class LocalFileStorage implements FileStorage {
  constructor(private readonly root: string) {}

  async put(key: string, data: Uint8Array): Promise<void> {
    const path = this.path(key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
  }

  async get(key: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.path(key)));
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  /** Keys can never point outside the storage root. */
  private path(key: string): string {
    const path = normalize(join(this.root, key));
    if (!path.startsWith(normalize(this.root) + sep))
      throw new StorageKeyError(`Invalid storage key: ${key}`);
    return path;
  }
}
