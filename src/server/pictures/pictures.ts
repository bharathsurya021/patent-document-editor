import 'server-only';
import { createHash } from 'node:crypto';
import { IMAGE_TYPES } from '@/server/documents/imageType';
import { fileStorage } from '@/server/files/storage';

const NAME = new RegExp(`^[0-9a-f]{64}\\.(${Object.keys(IMAGE_TYPES).join('|')})$`);
const OWNER_ID = /^[A-Za-z0-9_-]+$/;

/** Stores a picture for one user and returns its name, `<sha256>.<type>`. */
export async function addPicture(ownerId: string, bytes: Uint8Array, type: string): Promise<string> {
  const name = `${createHash('sha256').update(bytes).digest('hex')}.${type}`;
  if (!NAME.test(name)) throw new Error('Unknown picture type.');
  await fileStorage().put(key(ownerId, name), bytes, IMAGE_TYPES[type]);
  return name;
}

/** Null when this user has no picture of that name. */
export async function readPicture(ownerId: string, name: string): Promise<Uint8Array | null> {
  return NAME.test(name) ? fileStorage().get(key(ownerId, name)) : null;
}

function key(ownerId: string, name: string): string {
  if (!OWNER_ID.test(ownerId)) throw new Error('Invalid owner id.');
  return `images/${ownerId}/${name}`;
}
