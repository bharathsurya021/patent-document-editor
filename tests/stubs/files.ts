import type { FileStorage } from '@/server/files/storage';

/** File storage in memory. */
export function memoryFiles(): FileStorage & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async put(key, bytes) {
      files.set(key, bytes);
    },
    get: async (key) => files.get(key) ?? null,
    async delete(key) {
      files.delete(key);
    },
  };
}
