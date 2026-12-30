import 'server-only';
import { fileStorage } from '@/server/files/storage';
import type { VersionSummary } from './types';

const WORD_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const MAX_NAME = 80;

/** Every .docx file is a ZIP archive, which starts with these bytes. */
export const isWordFile = (bytes: Uint8Array): boolean => [0x50, 0x4b, 3, 4].every((byte, at) => bytes[at] === byte);

/** Stores a Word copy of a named version that can be opened without this application. */
export async function keepCopy(ownerId: string, documentId: string, version: VersionSummary, bytes: Uint8Array): Promise<void> {
  await fileStorage().put(`documents/${ownerId}/${documentId}/${copyName(version)}`, bytes, WORD_TYPE);
}

/** For example `2026-12-30 201530 Sent to client.docx`, in UTC: sorts by time, and equal names stay apart. */
export function copyName({ name = '', savedAt }: VersionSummary): string {
  const time = savedAt.slice(0, 19).replace('T', ' ').replaceAll(':', '');
  // What a file name may not hold on Windows, or would lead to another folder.
  const safe = name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ').trim();
  return `${time} ${[...safe].slice(0, MAX_NAME).join('').trim()}.docx`;
}
